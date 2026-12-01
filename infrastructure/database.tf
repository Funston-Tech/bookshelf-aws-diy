resource "aws_db_instance" "library" {
  identifier     = "${var.app_name}-postgres"
  engine         = "postgres"
  engine_version = var.db_engine_version
  instance_class = "db.t4g.micro"
  db_name        = var.db_name
  username       = var.db_username

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  manage_master_user_password = true
  db_subnet_group_name        = aws_db_subnet_group.library.name
  vpc_security_group_ids      = [aws_security_group.database.id]
  publicly_accessible         = false
  multi_az                    = false

  backup_retention_period    = 7
  deletion_protection        = true
  skip_final_snapshot        = false
  final_snapshot_identifier  = "${var.app_name}-postgres-final"
  auto_minor_version_upgrade = true
}
