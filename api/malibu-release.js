module.exports = async function handler(req, res) {
  const sendJSON = (status, body, cacheControl) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(JSON.stringify(body));
  };

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJSON(405, { error: 'method_not_allowed' }, 'no-store');
    return;
  }

  try {
    const { resolvePublicMalibuRelease } = await import('../j/latest-release.mjs');
    const { isAcceptedMalibuDownload } = await import('../j/release.mjs');
    // GitHub Latest when it carries a verified DMG; the verified fallback pin
    // when Latest is a CLI-only release without one.
    const release = await resolvePublicMalibuRelease();
    if (!isAcceptedMalibuDownload(release)) {
      throw new Error('resolved release failed public download checks');
    }
    sendJSON(
      200,
      {
        tag: release.tag,
        url: release.url,
        sha256: release.sha256,
        // Signed checksum list + detached ECDSA-P256 signature. The browser
        // re-verifies these against the committed release public key before
        // trusting the tag/SHA (j/release.mjs -> j/release-signature.mjs).
        checksums: release.checksums,
        checksumsSig: release.checksumsSig,
      },
      'public, s-maxage=300, stale-while-revalidate=3600',
    );
  } catch {
    sendJSON(502, { error: 'release_unavailable' }, 'no-store');
  }
};
