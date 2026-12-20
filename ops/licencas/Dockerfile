# Servidor de licenças do ez-ai (ADR-0053). Contexto de build: a raiz do repositório.
#   docker build -f ops/licencas/Dockerfile -t ez-ai-licencas .
FROM node:24-slim AS construcao
WORKDIR /app
COPY package.json package-lock.json tsconfig.json tsconfig.build.json ./
RUN npm ci --ignore-scripts
COPY src ./src
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=construcao /app/dist ./dist
# Dados (armazém, chave, pacotes) ficam num volume, fora da imagem.
RUN mkdir -p /dados && chown node:node /dados
VOLUME /dados
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["node", "dist/servidor-de-licencas/index.js"]
CMD ["serve", "--config", "/dados/servidor.json"]
