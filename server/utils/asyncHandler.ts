import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Express 4 não captura rejeições de handlers assíncronos: sem isso, um erro de
 * leitura/escrita de arquivo deixaria a requisição pendurada em vez de responder.
 */
export function wrap(handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}
