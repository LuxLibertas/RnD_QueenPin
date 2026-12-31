import { NextResponse, type NextRequest } from "next/server";
import { isLocalRequest } from "@/server/local-host";

export function proxy(request: NextRequest): NextResponse {
  if (!isLocalRequest(request.headers)) {
    return new NextResponse("This app only answers on localhost.", { status: 403 });
  }
  return NextResponse.next();
}
