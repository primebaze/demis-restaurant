import {
  getShootReference,
  uploadShootReference,
} from "@/lib/shoot-reference-api";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ token: string }> };
export async function GET(req: Request, props: Context) {
  const params = await props.params;
  return getShootReference(req, { kind: "editor", token: params.token });
}
export async function POST(req: Request, props: Context) {
  const params = await props.params;
  return uploadShootReference(req, { kind: "editor", token: params.token });
}
