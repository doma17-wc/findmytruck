import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: { code: string } }
) {
  // qr_hit() counts the scan and returns the destination in one call
  // (security definer), so the public key needs no access to qr_redirects.
  const { data: destinationUrl, error } = await supabase.rpc("qr_hit", {
    p_code: params.code,
  });

  if (error || typeof destinationUrl !== "string" || !destinationUrl) {
    return NextResponse.redirect(new URL("/", req.url), 302);
  }

  let destination = destinationUrl;
  try {
    const dest = new URL(destination);
    // Only ever redirect to our own site.
    if (dest.hostname !== "findmytruck.ch" && dest.hostname !== "www.findmytruck.ch") {
      return NextResponse.redirect(new URL("/", req.url), 302);
    }
    dest.searchParams.set("src", "qr");
    destination = dest.toString();
  } catch {
    return NextResponse.redirect(new URL("/", req.url), 302);
  }

  return NextResponse.redirect(destination, 302);
}
