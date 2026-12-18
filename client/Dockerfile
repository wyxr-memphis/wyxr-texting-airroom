# The React app for the WYXR apps box: built here, served by a tiny Caddy.
# Build context: client/. Same host as the API, so socket.io connects
# same-origin (REACT_APP_WS_SAME_ORIGIN) and the API is called with relative URLs.
FROM node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG REACT_APP_LISTENER_PHONE
ENV REACT_APP_LISTENER_PHONE=$REACT_APP_LISTENER_PHONE \
    REACT_APP_WS_SAME_ORIGIN=true
RUN npm run build

FROM caddy:2-alpine
COPY --from=build /src/build /srv
COPY web.Caddyfile /etc/caddy/Caddyfile
