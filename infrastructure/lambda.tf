resource "aws_cloudwatch_log_group" "library_api" {
  name              = "/aws/lambda/${var.app_name}-api"
  retention_in_days = 14
}

resource "aws_iam_role" "library_api" {
  name = "${var.app_name}-api"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "library_api_logs" {
  role       = aws_iam_role.library_api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy_attachment" "library_api_vpc" {
  role       = aws_iam_role.library_api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}

resource "aws_iam_role_policy" "library_api_secret" {
  name = "${var.app_name}-database-secret"
  role = aws_iam_role.library_api.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = aws_db_instance.library.master_user_secret[0].secret_arn
    }]
  })
}

data "archive_file" "library_api" {
  type        = "zip"
  source_dir  = "${path.module}/${var.lambda_dist_path}"
  output_path = "${path.module}/../.artifacts/library-api.zip"
}

resource "aws_lambda_function" "library_api" {
  function_name    = "${var.app_name}-api"
  role             = aws_iam_role.library_api.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.library_api.output_path
  source_code_hash = data.archive_file.library_api.output_base64sha256
  memory_size      = 256
  timeout          = 30

  vpc_config {
    subnet_ids         = data.aws_subnets.default.ids
    security_group_ids = [aws_security_group.lambda.id]
  }

  environment {
    variables = {
      DATABASE_SECRET_ARN = aws_db_instance.library.master_user_secret[0].secret_arn
      DB_HOST             = aws_db_instance.library.address
      DB_PORT             = tostring(aws_db_instance.library.port)
      DB_NAME             = aws_db_instance.library.db_name
      SESSION_TTL_SECONDS = tostring(var.session_ttl_seconds)
      COOKIE_SECURE       = "true"
      ALLOWED_ORIGIN      = var.web_app_origin
    }
  }

  depends_on = [
    aws_cloudwatch_log_group.library_api,
    aws_iam_role_policy.library_api_secret,
    aws_iam_role_policy_attachment.library_api_logs,
    aws_iam_role_policy_attachment.library_api_vpc,
    aws_vpc_endpoint.logs,
    aws_vpc_endpoint.secretsmanager,
  ]
}

resource "aws_lambda_function_url" "library_api" {
  function_name      = aws_lambda_function.library_api.function_name
  authorization_type = "NONE"
}

resource "aws_lambda_permission" "library_api_url" {
  statement_id           = "AllowPublicFunctionUrl"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.library_api.function_name
  principal              = "*"
  function_url_auth_type = "NONE"
}
