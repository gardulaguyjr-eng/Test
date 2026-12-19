import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor, Inject } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, type Observable } from 'rxjs';
import { ROUTE_META, type RouteDef } from './endpoint.js';

/**
 * Antworten werden durch das Zod-Schema der Route geführt: unbekannte Felder werden entfernt,
 * damit nie mehr Daten als dokumentiert ausgeliefert werden (Datenminimierung, ARC-005).
 */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const def = this.reflector.get<RouteDef | undefined>(ROUTE_META, context.getHandler());
    return next.handle().pipe(map((value: unknown) => (def?.response ? def.response.parse(value) : undefined)));
  }
}
