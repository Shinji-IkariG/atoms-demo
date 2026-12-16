import type { ProblemCode } from '../shared/contracts.ts'

export class ApiError extends Error {
  status: number
  code: ProblemCode
  constructor(status: number, code: ProblemCode, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
export const missing = () => new ApiError(404, 'NOT_FOUND', '当前工作区没有这条记录。请检查地址，或回到原来的浏览器。')
export const conflict = (message = '项目已在其他页面更新，请刷新后再试。') => new ApiError(409, 'CONFLICT', message)
