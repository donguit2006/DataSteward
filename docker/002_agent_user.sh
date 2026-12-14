#!/bin/bash
# Tạo user đăng nhập chỉ đọc cho agent từ biến môi trường.
# PostgreSQL chỉ chạy file này khi volume dữ liệu còn trống (lần khởi tạo đầu).
set -e
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
     -v agent_user="$AGENT_DB_USER" -v agent_password="$AGENT_DB_PASSWORD" <<'SQL'
CREATE USER :"agent_user" PASSWORD :'agent_password' IN ROLE datasteward_agent_ro;
-- Đây là lớp phòng thủ thứ hai. Lớp chính là việc role không có quyền ghi ở bất kỳ đâu.
ALTER USER :"agent_user" SET default_transaction_read_only = on;
ALTER USER :"agent_user" SET statement_timeout = '10s';
SQL
