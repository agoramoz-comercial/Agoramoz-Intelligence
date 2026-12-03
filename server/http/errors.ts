export class AppError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 500,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
    public actionRequired?: string,
  ) {
    super(message)
  }
}
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} não encontrado.`)
export const forbidden = (perm: string) =>
  new AppError(403, 'FORBIDDEN', 'Sem permissão para esta operação.', { permission: perm })
