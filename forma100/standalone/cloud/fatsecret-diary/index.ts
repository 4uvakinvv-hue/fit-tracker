import { createDiaryHandler } from './handler.mjs';

Deno.serve(createDiaryHandler((key: string) => Deno.env.get(key)));
