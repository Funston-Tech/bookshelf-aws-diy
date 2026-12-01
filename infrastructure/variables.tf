variable "aws_region" {
  description = "AWS region for the database and API"
  type        = string
}

variable "web_app_origin" {
  description = "Web app origin allowed to make authenticated requests, without a trailing slash"
  type        = string

  validation {
    condition     = can(regex("^https?://[^/]+$", var.web_app_origin))
    error_message = "Web app origin must be an HTTP(S) origin with no path or trailing slash."
  }
}

variable "app_name" {
  description = "Prefix used for resource names"
  type        = string
  default     = "bookshelf"
}

variable "db_name" {
  description = "PostgreSQL database name"
  type        = string
  default     = "bookshelf"
}

variable "db_username" {
  description = "PostgreSQL master username"
  type        = string
  default     = "bookshelf"
}

variable "db_engine_version" {
  description = "PostgreSQL engine version"
  type        = string
  default     = "16.8"
}

variable "session_ttl_seconds" {
  description = "Lifetime of an authenticated session"
  type        = number
  default     = 604800

  validation {
    condition = (
      var.session_ttl_seconds >= 1 &&
      var.session_ttl_seconds <= 31536000 &&
      floor(var.session_ttl_seconds) == var.session_ttl_seconds
    )
    error_message = "Session lifetime must be a whole number of seconds between one second and one year."
  }
}

variable "lambda_dist_path" {
  description = "Path from this directory to the bundled Lambda directory"
  type        = string
  default     = "../dist/lambda"
}
