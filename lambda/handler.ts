import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import { createApplication, type Application } from "./application";
import { apiRequestFromEvent, lambdaResultFromResponse } from "./aws-adapter";
import { createEnvironmentRepository } from "./database";

let applicationPromise: Promise<Application> | undefined;

function getApplication(): Promise<Application> {
  applicationPromise ??= createEnvironmentRepository()
    .then((repository) =>
      createApplication({
        repository,
        sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS ?? 604800),
        secureCookie: process.env.COOKIE_SECURE !== "false",
        allowedOrigins: process.env.ALLOWED_ORIGIN ? [process.env.ALLOWED_ORIGIN] : [],
      }),
    )
    .catch((error) => {
      applicationPromise = undefined;
      throw error;
    });
  return applicationPromise;
}

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const application = await getApplication();
  const response = await application(apiRequestFromEvent(event));
  return lambdaResultFromResponse(response);
}
