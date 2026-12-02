import { Suspense } from "react";
import { FetchHistoryDetail } from "../../../../../components/classcard/FetchHistoryDetail";

async function FetchHistoryDetailContent({
  params,
}: {
  params: Promise<{ historyId: string }>;
}) {
  const { historyId } = await params;
  return <FetchHistoryDetail historyId={historyId} />;
}

export default function FetchHistoryDetailPage({
  params,
}: {
  params: Promise<{ historyId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-slate-500">
          Loading fetch run details…
        </div>
      }
    >
      <FetchHistoryDetailContent params={params} />
    </Suspense>
  );
}
