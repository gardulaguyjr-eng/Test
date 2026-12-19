import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { ContextRequest } from './context.js';

/** Anfragekontext (Prinzipal, Standort, Korrelations-ID). */
export const Ctx = createParamDecorator((_data: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<ContextRequest>().ctx);

/** Mit Zod geprüfter Body/Query/Params. */
export const Body = createParamDecorator((_d: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<ContextRequest>().ctx.input.body);
export const Query = createParamDecorator((_d: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<ContextRequest>().ctx.input.query);
export const Params = createParamDecorator((_d: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<ContextRequest>().ctx.input.params);
