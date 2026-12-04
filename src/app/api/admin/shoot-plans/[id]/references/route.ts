import {
  getShootReference,
  uploadShootReference,
} from "@/lib/shoot-reference-api";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
export async function GET(req: Request, props: Context) {
  const params = await props.params;
  return getShootReference(req, { kind: "admin", id: params.id });
}
export async function POST(req: Request, props: Context) {
  const params = await props.params;
  return uploadShootReference(req, { kind: "admin", id: params.id });
}
