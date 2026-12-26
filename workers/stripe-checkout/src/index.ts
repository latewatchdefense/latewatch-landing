import { handleRequest } from "./app";
import { D1OrderStore } from "./store/d1";
import { asWorkerBindings } from "./types";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, asWorkerBindings(env), { store: new D1OrderStore(env.DB) });
  },
} satisfies ExportedHandler<Env>;
