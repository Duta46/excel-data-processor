import dotenv from 'dotenv';

const ENV_LOADED_KEY = '__sapa_env_loaded__';

if (!globalThis[ENV_LOADED_KEY]) {
    const dotenvPath = process.env.dotenv_config_path || process.env.DOTENV_CONFIG_PATH;
    const config = dotenvPath ? { path: dotenvPath, quiet: true } : { quiet: true };
    dotenv.config(config);
    globalThis[ENV_LOADED_KEY] = true;
}

