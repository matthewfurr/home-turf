{ pkgs, ... }:

{
  languages.javascript = {
    enable = true;
    package = pkgs.nodejs_26;
    pnpm.enable = true;
    pnpm.install.enable = true;
  };

  services.postgres = {
    enable = true;
    listen_addresses = "127.0.0.1";
    port = 5433;
    initialDatabases = [ { name = "home_turf"; } ];
  };

  env.DATABASE_URL = "postgres://127.0.0.1:5433/home_turf";
  env.TEST_DATABASE_URL = "postgres://127.0.0.1:5433/postgres";
  env.ORIGIN = "http://localhost:5173";
  # Public, so for development only. A real install sets its own.
  env.BETTER_AUTH_SECRET = "development-only-secret-never-use-in-production";

  scripts.dev.exec = ''pnpm run dev "$@"'';
  scripts.tests.exec = ''pnpm run test "$@"'';
  scripts.lint.exec = ''pnpm run lint "$@"'';
  scripts.db-migrate.exec = ''pnpm run db:migrate "$@"'';
  scripts.data-validate.exec = ''pnpm run data:validate "$@"'';

  processes.app.exec = "pnpm dev";

  git-hooks.hooks.lint = {
    enable = true;
    name = "lint";
    entry = "pnpm run lint";
    language = "system";
    pass_filenames = false;
  };
}
