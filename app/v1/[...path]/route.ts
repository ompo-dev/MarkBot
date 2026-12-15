import {cloudHandle} from "../../../services/cloud-app";
import {nextDashboard} from "../../../services/next-dashboard-cache";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export const GET=(request:Request)=>cloudHandle(request,nextDashboard);
const handle=(request:Request)=>cloudHandle(request);
export const POST=handle,PUT=handle,PATCH=handle,DELETE=handle,HEAD=handle,OPTIONS=handle;
