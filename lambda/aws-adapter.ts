import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import type { ApiRequest, ApiResponse } from "./application";

export function apiRequestFromEvent(event: APIGatewayProxyEventV2): ApiRequest {
  const headers: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(event.headers)) {
    headers[name.toLowerCase()] = value;
  }
  if (event.cookies?.length) {
    headers.cookie = [headers.cookie, ...event.cookies].filter(Boolean).join("; ");
  }

  return {
    method: event.requestContext.http.method,
    path: event.rawPath,
    headers,
    body: event.body
      ? event.isBase64Encoded
        ? Buffer.from(event.body, "base64").toString("utf8")
        : event.body
      : undefined,
  };
}

export function lambdaResultFromResponse(
  response: ApiResponse,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode: response.statusCode,
    headers: response.headers,
    body: response.body,
    cookies: response.cookies,
    isBase64Encoded: false,
  };
}
