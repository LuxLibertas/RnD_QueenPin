import { NextResponse, type NextRequest } from "next/server";
import { isLocalHostHeader } from "@/server/local-host";

export function proxy(request: NextRequest): NextResponse {
  if (!isLocalHostHeader(request.headers.get("host"))) {
    return new NextResponse("This app only answers on localhost.", { status: 403 });
  }
  return NextResponse.next();
}
