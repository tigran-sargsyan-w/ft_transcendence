# Backend Vault Agent — dedicated secret delivery

exit_after_auth = false

vault {
  address = "https://vault:8200"
  ca_cert = "/vault/tls/ca.crt"
}

auto_auth {
  method "approle" {
    mount_path = "auth/approle"

    config = {
      role_id_file_path = "/vault/auth/role_id"
      secret_id_file_path = "/vault/auth/secret_id"

      remove_secret_id_file_after_reading = false
    }
  }
  sink "file" {
    config = {
      path = "/vault/runtime/agent/token"
      mode = 0400
    }
  }
}

template {
  contents = "{{ with secret \"kv/data/ft-transcendence/dev/backend\" }}{{ .Data.data.database_url }}{{ end }}"

  destination = "/vault/rendered/database_url"

  perms = "0440"
  backup = false
  error_on_missing_key = true
}

# When the public Client ID is absent, render an empty file without looking
# up a nonexistent KV path. A configured deployment requires the secret.
template {
  contents = "{{ if env \"GITHUB_CLIENT_ID\" }}{{ with secret \"kv/data/ft-transcendence/dev/oauth/github\" }}{{ .Data.data.client_secret }}{{ end }}{{ end }}"

  destination = "/vault/rendered/github_client_secret"

  perms = "0440"
  backup = false
  error_on_missing_key = true
}

template {
  contents = "{{ with secret \"kv/data/ft-transcendence/dev/auth/2fa\" }}{{ .Data.data.encryption_key }}{{ end }}"

  destination = "/vault/rendered/two_factor_encryption_key"

  perms = "0440"
  backup = false
  error_on_missing_key = true
}
