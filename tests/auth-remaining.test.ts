import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import type { Request } from 'express';
import { chromium } from '@playwright/test';
import { authenticate, projectAdmin } from '../apps/api/src/auth.js';
import { isolatedApi } from './helpers/isolated-api.js';

test('작업 2 남은 인증·권한 검증', async (t) => {
  const f = await isolatedApi(t);
  await t.test('비인증 보호 API 및 세션 폐기 후 명시적 쿠키 재사용 거부', async () => {
    for (const path of ['/auth/me', '/projects', `/projects/${f.a.key}/members`]) {
      assert.equal((await f.request(path)).response.status, 401);
    }
    const session = await f.login();
    const result = await f.request('/auth/logout', { method: 'POST', headers: { Cookie: session.cookie, Origin: f.origin, 'X-CSRF-Token': session.csrf } });
    assert.equal(result.response.status, 200);
    assert.equal((await f.request('/projects', { headers: { Cookie: session.cookie } })).response.status, 401);
  });

  await t.test('관리자·일반 구성원 판정은 DB 역할을 따르고 조작 입력을 무시', async () => {
    for (const [user, expectedRole] of [[f.admin, 'admin'], [f.member, 'member']] as const) {
      const session = await f.login(user);
      const result = await f.request('/auth/me?role=admin', { headers: { Cookie: session.cookie, 'X-Role': 'admin' } });
      assert.equal(result.body.data.projects[0].role, expectedRole);
      const req = { headers: { cookie: session.cookie } } as Request;
      req.actor = await authenticate(req, f.database, {});
      if (expectedRole === 'admin') assert.equal((await projectAdmin(f.database, req, f.a.key)).role, 'admin');
      else await assert.rejects(projectAdmin(f.database, req, f.a.key), { status: 403 });
    }
  });

  await t.test('두 프로젝트의 목록·사용자 데이터 상호 격리', async () => {
    for (const [user, own, other] of [[f.member, f.a, f.b], [f.outsider, f.b, f.a]] as const) {
      const session = await f.login(user);
      const projects = await f.request('/projects', { headers: { Cookie: session.cookie } });
      assert.deepEqual(projects.body.data.map((project: { id: string }) => project.id), [own.id]);
      const members = await f.request(`/projects/${own.key}/members`, { headers: { Cookie: session.cookie } });
      assert.equal(members.response.status, 200);
      const denied = await f.request(`/projects/${other.key}/members`, { headers: { Cookie: session.cookie } });
      assert.equal(denied.response.status, 403);
      assert.ok(!JSON.stringify(denied.body).includes(other.key));
    }
  });

  await t.test('JWT의 필수 클레임 누락·비정수 시각 및 기존 관리자 신원 승격 거부', async () => {
    for (const claim of ['iss', 'aud', 'sub', 'iat', 'exp', 'project_key']) {
      const token = await f.bearer(f.a, { [claim]: undefined });
      assert.equal((await f.request('/projects', { headers: { Authorization: `Bearer ${token}` } })).response.status, 401);
    }
    const now = Math.floor(Date.now() / 1000);
    for (const changes of [{ iat: now - 0.5 }, { exp: now + 100.5 }, { iat: now + 1 }, { exp: now + 301 }]) {
      const token = await f.bearer(f.a, changes);
      assert.equal((await f.request('/projects', { headers: { Authorization: `Bearer ${token}` } })).response.status, 401);
    }
    await f.client.query('INSERT INTO user_identities(provider,external_subject,user_id) VALUES($1,$2,$3)', [f.a.key, 'linked-admin', f.admin.id]);
    const token = await f.bearer(f.a, { sub: 'linked-admin', role: 'admin' });
    assert.equal((await f.request(`/projects/${f.a.key}/members`, { headers: { Authorization: `Bearer ${token}` } })).response.status, 403);
  });

  await t.test('실제 브라우저의 세 계정 역할·프로젝트 격리·로그아웃 쿠키 재전송', async () => {
    let stage = 'launch';
    let browser;
    try {
      const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
      assert.ok(existsSync(executablePath), '해시 기록에 포함된 로컬 브라우저가 필요합니다.');
      browser = await chromium.launch({ executablePath, headless: true });
      const publicOrigin = new URL(process.env.VITE_FEEDBACK_API_BASE_URL ?? 'http://127.0.0.1:4000').origin;
      assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(publicOrigin).hostname));
      for (const [user, own, other, role] of [[f.admin, f.a, f.b, 'admin'], [f.member, f.a, f.b, 'member'], [f.outsider, f.b, f.a, 'member']] as const) {
        const context = await browser.newContext();
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        await page.route(`${publicOrigin}/api/v1/**`, (route) => route.continue({ url: route.request().url().replace(publicOrigin, f.apiOrigin) }));
        stage = 'login';
        await page.goto(f.origin);
        await page.locator('input[name=login_name]').fill(user.loginName);
        await page.locator('input[name=password]').fill(f.password);
        await page.locator('form').getByRole('button').click();
        await page.locator('[data-action=logout]').waitFor();
        const bodyText = await page.locator('body').innerText();
        assert.ok(bodyText.includes(own.key));
        assert.ok(!bodyText.includes(other.key));
        stage = 'role-and-project';
        const me = await context.request.get(`${f.apiOrigin}/api/v1/auth/me`);
        assert.equal(me.status(), 200);
        const meData = (await me.json()).data;
        assert.equal(meData.projects[0].role, role);
        assert.equal((await context.request.get(`${f.apiOrigin}/api/v1/projects/${other.key}/members`)).status(), 403);
        const stored = (await context.cookies()).find((cookie) => cookie.name === 'feedback_hub_session');
        assert.ok(stored?.httpOnly && stored.sameSite === 'Lax');
        const oldCookie = `${stored!.name}=${stored!.value}`;
        stage = 'browser-jwt';
        const now = Math.floor(Date.now() / 1000);
        for (const [token, status] of [[await f.bearer(), 403], [await f.bearer(f.a, {}, f.secretB), 401],
          [await f.bearer(f.a, { iat: now - 301, exp: now - 1 }), 401], [await f.bearer(f.a, { project_key: f.b.key }), 401]] as const) {
          const actual = await page.evaluate(async ({ url, token }) => (await fetch(url, { headers: { Authorization: `Bearer ${token}` } })).status,
            { url: `${publicOrigin}/api/v1/projects`, token });
          assert.equal(actual, status);
        }
        stage = 'logout-replay';
        await page.locator('[data-action=logout]').click();
        await page.locator('input[name=login_name]').waitFor();
        const replay = await context.request.get(`${f.apiOrigin}/api/v1/auth/me`, { headers: { Cookie: oldCookie } });
        assert.equal(replay.status(), 401);
        if (user === f.admin) {
          stage = 'keyboard-and-expiry';
          await page.locator('input[name=login_name]').fill(user.loginName);
          await page.keyboard.press('Tab');
          assert.ok(await page.locator('input[name=password]').evaluate(el => el === document.activeElement));
          await page.keyboard.type(f.password);
          await page.keyboard.press('Enter');
          const bell = page.locator('[data-action=notifications]');
          await bell.focus();
          await page.keyboard.press('Enter');
          await page.locator('.notification-panel').waitFor();
          await page.keyboard.press('Escape');
          assert.equal(await bell.getAttribute('aria-expanded'), 'false');
          await page.getByRole('searchbox', { name: '피드백 검색' }).focus();
          await page.keyboard.press('Tab');
          assert.ok(await page.getByRole('button', { name: '보드', exact: true }).evaluate(el => el === document.activeElement));
          await context.clearCookies();
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.type('만료 확인');
          await page.keyboard.press('Enter');
          await page.locator('input[name=login_name]').waitFor();
          assert.match(await page.locator('[role=alert]').innerText(), /세션이 만료/);
        }
        await context.close();
      }
      stage = 'member-form';
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      await page.route(publicOrigin + '/api/v1/**', route => route.continue({ url: route.request().url().replace(publicOrigin, f.apiOrigin) }));
      await page.goto(f.origin);
      const enterProject = async (name: string) => {
        await page.locator('input[name=login_name]').fill(name);
        await page.locator('input[name=password]').fill(f.password);
        await page.keyboard.press('Enter');
        await page.locator('a[href="#projects"]').press('Enter');
        await page.locator('.project-list button').first().press('Enter');
        await page.locator('.project-detail').waitFor();
      };
      await enterProject(f.admin.loginName);
      stage = 'member-open';
      const summary = page.locator('.project-detail summary').filter({ hasText: '구성원 추가' });
      await summary.press('Enter');
      const form = page.locator('.project-detail details form');
      const choice = form.getByRole('combobox', { name: '계정 선택' });
      await page.keyboard.press('Tab');
      assert.ok(await choice.evaluate(el => el === document.activeElement));
      const submitMember = async (code: number) => {
        stage = 'member-submit-' + code;
        const response = page.waitForResponse(r => r.url().endsWith('/members') && r.request().method() === 'POST');
        await form.getByRole('button', { name: '일반 구성원으로 추가' }).press('Enter');
        const status = (await response).status();
        stage += '-received-' + status;
        assert.equal(status, code);
        await form.getByRole('status').filter({ hasText: code === 201 ? '추가했습니다' : '확인' }).waitFor();
      };
      for (const code of [201, 409]) {
        await form.getByLabel('로그인 이름').fill(f.outsider.loginName);
        await submitMember(code);
      }
      stage = 'create-member';
      const login = 'browser-' + randomUUID();
      await choice.selectOption('new');
      await form.getByLabel('로그인 이름').fill(login);
      await form.getByLabel('표시 이름').fill('브라우저 검증');
      await form.getByLabel('비밀번호').fill(f.password);
      await submitMember(201);
      assert.equal(await form.locator('input[type=password]').count(), 0);
      await page.locator('[data-action=logout]').press('Enter');
      await page.locator('input[autocomplete=username]').waitFor();
      stage = 'member-login';
      await enterProject(login);
      assert.equal(await summary.count(), 0);
      assert.equal(await page.getByRole('button', { name: '프로젝트 수정' }).count(), 0);
      await page.close();
    } catch (error) {
      const line = error instanceof Error && error.stack?.match(/auth-remaining\.test\.ts:\d+/)?.[0];
      throw new Error(`인증 브라우저 검사 실패: stage=${stage}, type=${error instanceof Error ? error.name : 'UnknownError'}, line=${line}`);
    } finally { await browser?.close(); }
  });
});
