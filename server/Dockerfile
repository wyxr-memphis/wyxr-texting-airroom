# API, Twilio/Slack webhooks and socket.io for the WYXR apps box (Lightsail).
# Build context: server/. The box's edge Caddy sends /api, /admin, /webhook,
# /slack, /socket.io and /health here; everything else goes to the web image.
FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production PORT=3001

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=node:node . .
USER node
EXPOSE 3001

# /health also checks the database connection.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+process.env.PORT+'/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "server.js"]
