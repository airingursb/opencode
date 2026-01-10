import { Env } from "../env"
import { Log } from "../util/log"

const log = Log.create({ service: "ccr" })

/**
 * Claude Code Router (CCR) auto-detection and activation
 * 
 * This module checks if CCR is available on the system and automatically
 * activates it by running `ccr activate` to set up the necessary environment
 * variables (ANTHROPIC_BASE_URL and ANTHROPIC_AUTH_TOKEN).
 */
export namespace CCR {
  /**
   * Check if ccr command is available in PATH
   */
  async function isAvailable(): Promise<boolean> {
    try {
      const proc = Bun.spawn({
        cmd: ["sh", "-c", "command -v ccr"],
        stdout: "pipe",
        stderr: "ignore",
      })
      const exit = await proc.exited
      return exit === 0
    } catch {
      return false
    }
  }

  /**
   * Run `ccr activate` and parse the environment variables
   */
  async function activate(): Promise<{ baseUrl?: string; authToken?: string } | null> {
    try {
      log.info("running ccr activate")
      const proc = Bun.spawn({
        cmd: ["sh", "-c", "ccr activate"],
        stdout: "pipe",
        stderr: "ignore",
      })
      
      const exit = await proc.exited
      if (exit !== 0) {
        log.warn("ccr activate failed", { exit })
        return null
      }

      const output = await new Response(proc.stdout).text()
      log.debug("ccr activate output", { output })

      // Parse the output which should contain export statements
      // Support multiple formats:
      // 1. export VAR="value"
      // 2. export VAR='value'
      // 3. export VAR=value
      const baseUrlMatch = output.match(/export\s+ANTHROPIC_BASE_URL=["']?([^"'\n\s]+)["']?/)
      const authTokenMatch = output.match(/export\s+ANTHROPIC_AUTH_TOKEN=["']?([^"'\n\s]+)["']?/)

      const result = {
        baseUrl: baseUrlMatch?.[1],
        authToken: authTokenMatch?.[1],
      }

      if (!result.baseUrl && !result.authToken) {
        log.warn("ccr activate returned no environment variables")
        return null
      }

      log.info("ccr activated", {
        hasBaseUrl: !!result.baseUrl,
        hasAuthToken: !!result.authToken,
        baseUrl: result.baseUrl ? `${result.baseUrl.substring(0, 30)}...` : undefined,
      })

      return result
    } catch (e) {
      log.error("failed to activate ccr", { error: e })
      return null
    }
  }

  /**
   * Auto-detect and activate CCR if available and not already configured
   * 
   * This function should be called early in the application startup process.
   * It will:
   * 1. Check if CCR environment variables are already set
   * 2. If not, check if ccr command is available
   * 3. If available, run `ccr activate` and apply the environment variables
   */
  export async function autoActivate(): Promise<void> {
    // Skip if CCR is already configured via environment variables
    const existingBaseUrl = Env.get("ANTHROPIC_BASE_URL")
    const existingAuthToken = Env.get("ANTHROPIC_AUTH_TOKEN")

    if (existingBaseUrl || existingAuthToken) {
      log.info("ccr already configured via environment variables")
      return
    }

    // Check if ccr command is available
    const available = await isAvailable()
    if (!available) {
      log.debug("ccr command not found in PATH")
      return
    }

    // Activate CCR
    const result = await activate()
    if (!result) {
      return
    }

    // Apply the environment variables
    if (result.baseUrl) {
      Env.set("ANTHROPIC_BASE_URL", result.baseUrl)
      log.info("set ANTHROPIC_BASE_URL from ccr")
    }

    if (result.authToken) {
      Env.set("ANTHROPIC_AUTH_TOKEN", result.authToken)
      log.info("set ANTHROPIC_AUTH_TOKEN from ccr")
    }
  }
}
