// Accept only the publisher's own sign player, with no query, fragments or redirects.
export function clipUrl(html: string): string | null {
  const url = html.match(/<video\b[^>]*?\ssrc="([^"]+)"/i)?.[1];
  if (
    !url ||
    !/^https:\/\/dkn3dg181el03\.cloudfront\.net\/uzsl\/public\/dictionary\/[a-zA-Z0-9_\-/]+\.mp4$/.test(
      url,
    )
  )
    return null;
  return url;
}
