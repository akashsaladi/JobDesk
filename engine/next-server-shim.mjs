// The few pieces of "next/server" the career-ops route handlers use, on plain web Response/Request.
export class NextResponse extends Response {
  static json(body, init) { return Response.json(body, init); }
  static redirect(url, status = 307) { return Response.redirect(url, status); }
  static next() { return new Response(null, { status: 200 }); }
}
export class NextRequest extends Request {
  get nextUrl() { return new URL(this.url); }
}
export const after = (fn) => { queueMicrotask(() => Promise.resolve().then(fn).catch(() => {})); };
export const connection = async () => {};
