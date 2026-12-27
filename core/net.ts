const alias = process.env.HOST_ALIAS

/**
 * Where a machine's name leads from here. Inside the container, "localhost" would be the container itself, and the
 * user means their computer. Outside it (development) there is no "ollama" machine, so it is this one.
 */
export function reachHost(name: string): string {
  if (alias && /^(localhost|127(\.\d+){3}|\[::1\])$/.test(name)) return alias
  return !alias && name === 'ollama' ? '127.0.0.1' : name
}
export function reach(url: string): string {
  const u = new URL(url)
  u.hostname = reachHost(u.hostname)
  return u.href.replace(/\/$/, '')
}
