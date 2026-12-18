#!/bin/sh
set -eu
unset BUNDLE_PATH BUNDLE_BIN

bundle exec rails db:migrate data:migrate
# Upstream seeds an empty installation with a public demo password. Bind the
# owner by Keycloak subject first, since Dawarich won't auto-link by email.
bundle exec rails runner '
  if User.none?
    User.create!(provider: "openid_connect", uid: ENV.fetch("OWNER_SUBJECT"),
                 email: ENV.fetch("OWNER_EMAIL"), password: SecureRandom.hex(32), admin: true)
  end
  Rails.application.load_seed
'
exec bundle exec bin/rails server -p 3000 -b 0.0.0.0
