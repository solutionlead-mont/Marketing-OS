import RequestWorkflowClient from './workflow-client';

export const instant = false;

export default async function RequestWorkflowPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RequestWorkflowClient id={id} />;
}
