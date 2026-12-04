import ShootPlanDetail from "@/components/admin/ShootPlanDetail";
export default async function ShootPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <ShootPlanDetail id={params.id} />;
}
