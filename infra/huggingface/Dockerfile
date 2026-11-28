# eloo backend on a free Hugging Face Docker Space.
# The Space holds only this file and README.md; the code is fetched from the private
# GitHub repo at build time with a read-only token (Space secret GITHUB_TOKEN),
# and the token is never kept in the image.
FROM node:22-alpine
RUN apk add --no-cache git
WORKDIR /src
RUN --mount=type=secret,id=GITHUB_TOKEN,mode=0444,required=true \
    git clone --depth 1 "https://x-access-token:$(cat /run/secrets/GITHUB_TOKEN)@github.com/omarwissamcpu/eloo.git" repo \
    && rm -rf repo/.git
WORKDIR /src/repo/backend
RUN npm ci --omit=dev --no-audit --no-fund --no-update-notifier
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
