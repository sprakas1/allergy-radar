/// <reference types="@cloudflare/workers-types" />
import { app } from "../../src/api/app.ts";

export const onRequest: PagesFunction = (context) => app.fetch(context.request, context.env);
