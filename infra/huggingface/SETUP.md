# Free test server on Hugging Face Spaces

1. huggingface.co → New Space → name `eloo-api`, SDK **Docker** (Blank), hardware **CPU basic (free)**, visibility **Public**
   (the address must be reachable by phones; the Space only contains the two files below, not the code).
2. Add `Dockerfile` and `README.md` from this folder to the Space (Files → Add file → Create new file).
3. Space → Settings → **Secrets**:
   - `GITHUB_TOKEN`: a GitHub fine-grained token with read-only **Contents** access to `omarwissamcpu/eloo` only
   - `DATABASE_URL`: `libsql://…turso.io`
   - `DATABASE_AUTH_TOKEN`: the Turso token
4. The Space builds and starts. Address: `https://<user>-eloo-api.hf.space` → check `/v1/health`.
5. After new code is pushed to GitHub: Space → Settings → **Factory rebuild**.

Free Spaces sleep after about 48 hours without visits and wake on the next request (~30 s).
