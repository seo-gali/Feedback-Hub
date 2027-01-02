FROM node:26.15.1-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS workspace
WORKDIR /app
RUN wget -qO /tmp/pnpm.tgz https://registry.npmjs.org/@pnpm/exe.linux-x64-musl/-/exe.linux-x64-musl-12.26.0.tgz \
  && echo "7ab629723ec6537354efef9792ccdd7029984977c40fb1aac8d241e51b1fcb5bdd90edebf361a701b01389b54d2131de2c87895aa730d80c9fdc6d901224c92a  /tmp/pnpm.tgz" | sha512sum -c - \
  && mkdir /opt/pnpm && tar -xzf /tmp/pnpm.tgz -C /opt/pnpm --strip-components=1 && rm /tmp/pnpm.tgz \
  && chmod +x /opt/pnpm/pnpm
ENV PATH=/opt/pnpm:$PATH CI=true
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY packages/contracts/package.json packages/contracts/
COPY packages/widget/package.json packages/widget/

FROM workspace AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY apps apps
COPY packages packages
COPY docs docs
ARG VITE_FEEDBACK_API_BASE_URL=http://127.0.0.1:4000
ENV VITE_FEEDBACK_API_BASE_URL=$VITE_FEEDBACK_API_BASE_URL
RUN pnpm --filter @feedback-hub/contracts build && pnpm --filter @feedback-hub/api build && pnpm --filter @feedback-hub/admin build

FROM workspace AS runtime-packages
RUN pnpm install --prod --frozen-lockfile --ignore-scripts --filter @feedback-hub/api...

FROM node:26.15.1-alpine3.25@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
WORKDIR /app
COPY --from=runtime-packages /app ./
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/admin/dist apps/admin/dist
COPY scripts/container-start.mjs scripts/
RUN mkdir -p .local/storage && chown -R node:node .local
USER node
EXPOSE 5174 8000
CMD ["node", "scripts/container-start.mjs"]
