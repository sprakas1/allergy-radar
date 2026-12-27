/// <reference types="@cloudflare/workers-types" />
import { app, type ApiEnv } from "../../src/api/app.ts";

export const onRequest: PagesFunction<ApiEnv> = (context) => app.fetch(context.request, context.env);
