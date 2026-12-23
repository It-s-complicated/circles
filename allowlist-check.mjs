setInterval(() => {
  for (const url of process.env.COOLIFY_URL.split(',').flatMap((u) => [u, u.replace('https', 'http')]))
    fetch(url, { redirect: 'manual' }).then(
      (r) => console.log('ALLOWLIST', r.status, url),
      (e) => console.log('ALLOWLIST', String(e.cause ?? e), url),
    )
}, 60000)
