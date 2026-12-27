import page from "./index.html"
import { handle, cleanup } from "./cloud.ts"

export default {
  fetch(request, env) { return handle(request, env, page) },
  scheduled(_event, env, ctx) { ctx.waitUntil(cleanup(env.DB)) }
}
