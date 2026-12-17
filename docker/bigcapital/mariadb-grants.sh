#!/bin/sh
# The published MariaDB image creates the application user for one database.
# Bigcapital also creates a database per organisation, so the user needs
# permission to do that. This script is ours. It is not from that project.
set -eu
mysql -uroot -p"$MYSQL_ROOT_PASSWORD" <<SQL
GRANT ALL PRIVILEGES ON *.* TO '${MYSQL_USER}'@'%' WITH GRANT OPTION;
FLUSH PRIVILEGES;
SQL
