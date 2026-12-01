output "api_url" {
  description = "Value for the web app's BOOKSHELF_API_URL"
  value       = aws_lambda_function_url.library_api.function_url
}

output "database_endpoint" {
  description = "Private PostgreSQL endpoint"
  value       = aws_db_instance.library.endpoint
}

output "database_secret_arn" {
  description = "RDS-managed master secret used by the Lambda API"
  value       = aws_db_instance.library.master_user_secret[0].secret_arn
}
