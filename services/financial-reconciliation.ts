import {one,type Query} from "../packages/db";
// Read-only consistency check. All amounts are integer cents. A clean report
// proves internal sandbox accounting consistency, not bank reconciliation.
export async function reconcileFinancialState(q:Query){
 const r=await one(q,`WITH balances AS (
   SELECT proposal_id,sum(amount_cents)::bigint AS net FROM ledger GROUP BY proposal_id
 ), allocated AS (
   SELECT p.campaign_id,sum(l.amount_cents)::bigint AS cents
   FROM ledger l JOIN proposals p ON p.id=l.proposal_id
   WHERE l.event_key=p.id||':paid:cash' AND l.account='SANDBOX_CASH'
   GROUP BY p.campaign_id
 ), earned AS (
   SELECT substring(account from 7) AS admin_id,-sum(amount_cents)::bigint AS cents
   FROM ledger WHERE account LIKE 'ADMIN:%' GROUP BY account
 ), withdrawals AS (
   SELECT admin_id,sum(amount_cents)::bigint AS cents FROM payouts
   WHERE status<>'CANCELLED' GROUP BY admin_id
 )
 SELECT
 (SELECT count(*)::int FROM balances WHERE net<>0) AS unbalanced_ledger,
 (SELECT count(*)::int FROM proposals WHERE gross_cents<>admin_cents+platform_cents OR costs_cents>platform_cents) AS invalid_split,
 (SELECT count(*)::int FROM payments pay LEFT JOIN allocated a ON a.campaign_id=pay.campaign_id
   WHERE pay.status IN ('PAID','LATE_PAYMENT_REFUND_REQUIRED','REFUNDED') AND
   (COALESCE(a.cents,0)+pay.unallocated_cents+pay.unused_refund_cents<>pay.amount_cents OR pay.paid_at IS NULL)) AS invalid_payment_allocation,
 (SELECT count(*)::int FROM withdrawals w LEFT JOIN earned e ON e.admin_id=w.admin_id
   WHERE w.cents>COALESCE(e.cents,0)) AS excessive_payout,
 (SELECT count(*)::int FROM deliveries l JOIN proposals p ON p.id=l.proposal_id
   WHERE NOT EXISTS(SELECT 1 FROM ledger e WHERE e.proposal_id=p.id AND e.event_key=p.id||':paid:cash' AND e.amount_cents=p.gross_cents)) AS unfunded_delivery,
 (SELECT count(*)::int FROM payment_provider_charges WHERE state IN ('CREATING','UNCERTAIN')) AS provider_review,
 (SELECT count(*)::int FROM payments WHERE status='LATE_PAYMENT_REFUND_REQUIRED' OR (status='PAID' AND unused_refund_cents>0)) AS refund_review,
 (SELECT count(*)::int FROM inbox WHERE source='PAYMENT_SANDBOX' AND (resource_id IS NULL OR payload_hash IS NULL)) AS legacy_receipts`);
 if(!r)throw Error("RECONCILIATION_UNAVAILABLE");
 const anomalies={unbalancedLedger:Number(r.unbalanced_ledger),invalidSplit:Number(r.invalid_split),invalidPaymentAllocation:Number(r.invalid_payment_allocation),excessivePayout:Number(r.excessive_payout),unfundedDelivery:Number(r.unfunded_delivery)};
 return {consistent:Object.values(anomalies).every(n=>n===0),anomalies,review:{provider:Number(r.provider_review),refund:Number(r.refund_review),legacyReceipts:Number(r.legacy_receipts)},sandbox:true,bankReconciled:false};
}
