'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, ApiError } from '@/lib/api';
import { getPublicCourseById, formatPrice } from '@/lib/public-catalog';
import { Action, Feedback, styles } from '@/components/Dashboard/admin/AuthoringUI';
import { StandalonePanel } from '@/components/ui/StandalonePanel';
import { paymentRedirect } from '@/lib/payment-checkout';
import { WorkspaceHeading, WorkspacePanel } from './WorkspaceUI';

interface Line { courseId: string; cartItemId?: number; title: string; price: string; }

export function CourseCheckout({ workspace = false }: { workspace?: boolean }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [total, setTotal] = useState('0.00');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');
  const [needsLogin, setNeedsLogin] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  const [settled, setSettled] = useState('');
  const [returnTo, setReturnTo] = useState('/checkout/');
  const [installmentNumber, setInstallmentNumber] = useState(1);
  const [splitPayment, setSplitPayment] = useState(false);
  const [remaining, setRemaining] = useState('');
  const submitting = useRef(false);
  const load = useCallback(async () => {
    setLoading(true); setError(''); setLines([]); setRemaining('');
    setReturnTo((workspace ? '/dashboard/checkout/' : '/checkout/') + window.location.search);
    if (!api.getToken()) { setNeedsLogin(true); setLoading(false); return; }
    try {
      const user = await api.getMe();
      if (user.role !== 'student') throw new Error('Course checkout is available to student accounts. Sign in with your student account.');
      setEmail(user.email); setNeedsLogin(false);
      const courseId = new URLSearchParams(window.location.search).get('course_id');
      if (courseId) {
        const course = await getPublicCourseById(courseId);
        const requestedInstallment = new URLSearchParams(window.location.search).get('installment') === '2' ? 2 : 1;
        const price = course.installment_eligible ? (requestedInstallment === 1 ? course.installment_first_amount : course.installment_final_amount) : course.price;
        setInstallmentNumber(requestedInstallment); setLines([{ courseId: String(course.id), title: course.title, price: price || course.price }]);
        setSplitPayment(Boolean(course.installment_eligible));
        if (course.installment_eligible && requestedInstallment === 1) setRemaining(course.installment_final_amount ?? '');
        setTotal(price || course.price);
      } else {
        setSplitPayment(false);
        const cart = await api.getCart();
        setLines(cart.items.map(item => ({ cartItemId: item.id, courseId: String(item.course.id), title: item.course.title, price: item.effective_price })));
        setTotal(cart.total);
      }
    } catch (err) {
      setNeedsLogin(err instanceof ApiError && err.status === 401);
      setError(err instanceof Error ? err.message : 'Could not confirm the order. Refresh checkout and try again.');
    } finally { setLoading(false); }
  }, [workspace]);
  useEffect(() => { void load(); }, [load]);
  async function pay() {
    if (submitting.current || loading || !lines.length) return;
    submitting.current = true; setPaying(true); setError('');
    try {
      const direct = lines.length === 1 && lines[0].cartItemId === undefined;
      const intakeParam = new URLSearchParams(window.location.search).get('intake');
      const intake = intakeParam === null ? undefined : Number(intakeParam);
      if (intake !== undefined && (!Number.isSafeInteger(intake) || intake < 1)) throw new Error('Choose a valid admission before paying.');
      if (direct && Number(total) === 0) {
        await api.enrollInCourse(lines[0].courseId, intake); setEnrolled(true); return;
      }
      const payment = direct
        ? await api.initializePayment({ course: lines[0].courseId, expected_total: total, intake, installment_number: installmentNumber })
        : await api.checkoutCart(lines.map(line => line.cartItemId!), total);
      if (!('reference' in payment)) {
        if (Number(total) !== 0) throw new Error('The server did not return a payment order. No payment has been started. Contact support.');
        setEnrolled(true); return;
      }
      if (payment.status === 'success') {
        // The server checked an earlier attempt with Paystack and confirmed
        // it. Sending the learner back to that link would only show
        // "we could not start this transaction".
        setSettled('Your earlier payment for this order is confirmed. Your enrollment is open.');
        return;
      }
      if (payment.status !== 'pending') {
        throw new Error(`This order could not be confirmed (reference ${payment.reference}). Do not pay again — contact the academy so it can be checked.`);
      }
      window.location.assign(paymentRedirect(payment, total));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start payment. Refresh checkout before trying again.');
    } finally { submitting.current = false; setPaying(false); }
  }
  const description = 'Prices are confirmed by the academy. Paid courses unlock after your payment has been verified.';
  const content = <>
    <Feedback error={error} />
    {loading ? <p role="status">Confirming your order...</p> : needsLogin ? <div className={styles.stack}>
      <p>Sign in or create an account before enrolling.</p><Link className={styles.action} href={'/login?next=' + encodeURIComponent(returnTo)}>Sign in</Link><Link className={styles.action} href={'/register?next=' + encodeURIComponent(returnTo)}>Create an account</Link>
    </div> : settled ? <div className={styles.stack}><Feedback message={settled} /><Link className={styles.action + ' ' + styles.primary} href="/dashboard/courses/">Open my courses</Link><Link className={styles.action} href="/dashboard/billing/">Payment history</Link></div> : enrolled ? <div className={styles.stack}><Feedback message="Your free-course enrollment is complete." /><Link className={styles.action + ' ' + styles.primary} href="/dashboard/courses/">Open my courses</Link></div> : <div className={styles.stack}>
      {lines.length > 0 && <>
        <p className={styles.muted}>Enrolling as {email}</p>
        <ul className={styles.list}>{lines.map(line => <li className={styles.row + ' ' + styles.between} key={line.courseId}><span>{line.title}</span><strong>{formatPrice(line.price)}</strong></li>)}</ul>
        <p className={styles.row + ' ' + styles.between}><strong>Due now</strong><strong>{formatPrice(total)}</strong></p>
        {remaining && <p className={styles.muted}>Final installment before the final month: {formatPrice(remaining)}.</p>}
        <Action intent="primary" loading={paying} onClick={pay}>{Number(total) === 0 ? 'Enroll for free' : splitPayment ? `Pay ${installmentNumber > 1 ? 'final installment' : 'first installment'} · ${formatPrice(total)}` : `Pay ${formatPrice(total)}`}</Action>
        <p className={styles.muted}>Review the <Link href="/terms/" target={workspace ? '_blank' : undefined}>terms</Link> and <Link href="/refund-policy/" target={workspace ? '_blank' : undefined}>refund policy</Link> before paying.</p>
      </>}
      {!error && !lines.length && <p>No courses selected. Add a course to your cart to continue.</p>}
      <div className={styles.row}><Action disabled={paying} onClick={load}>Refresh checkout</Action>{workspace ? <Link className={styles.action} href="/dashboard/courses/">Back to My Courses</Link> : <><Link className={styles.action} href="/cart/">Back to cart</Link><Link className={styles.action} href="/courses/">Browse courses</Link></>}</div>
    </div>}
  </>;
  return workspace
    ? <><WorkspaceHeading title="Review checkout" description={description} /><WorkspacePanel>{content}</WorkspacePanel></>
    : <StandalonePanel title="Review checkout" description={description}>{content}</StandalonePanel>;
}
