import {createDeleteAccountHandler} from './handler.js';
Deno.serve(createDeleteAccountHandler(name=>Deno.env.get(name)));
