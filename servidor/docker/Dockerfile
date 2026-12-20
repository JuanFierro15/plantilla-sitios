FROM php:8.2-apache

RUN apt-get update \
    && apt-get install -y --no-install-recommends libcurl4-openssl-dev libonig-dev unzip \
    && docker-php-ext-install pdo_mysql mbstring curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer

RUN mkdir -p /home/pharos/public_html /home/pharos/pharos-servidor

COPY salud.php /usr/local/bin/salud.php
COPY php.ini /usr/local/etc/php/conf.d/zz-pharos.ini

RUN printf '%s\n' \
    '<VirtualHost *:80>' \
    '    DocumentRoot /home/pharos/public_html' \
    '    <Directory /home/pharos/public_html>' \
    '        AllowOverride All' \
    '        Require all granted' \
    '    </Directory>' \
    '    ErrorLog ${APACHE_LOG_DIR}/error.log' \
    '    CustomLog ${APACHE_LOG_DIR}/access.log combined' \
    '</VirtualHost>' > /etc/apache2/sites-available/000-default.conf
