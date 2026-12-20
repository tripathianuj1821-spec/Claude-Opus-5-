import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { SubscriptionState } from './subscription';
import {
  mapFirestoreToSubscription,
  mapSubscriptionToFirestore,
  sanitizeDisplayName,
  sanitizeHttpsPhotoUrl,
} from './subscriptionMapper';

export interface EnsureUserResult {
  cloudSubscription: SubscriptionState | null;
}

/**
 * Ensures /users/{uid} and /users/{uid}/private/info exist and are fresh,
 * then loads /users/{uid}/private/subscription if present.
 * Note: API keys are NEVER stored in Firestore.
 */
export async function ensureUserRecords(user: User): Promise<EnsureUserResult> {
  const uid = user.uid;
  const profilePath = `users/${uid}`;
  const profileRef = doc(db, 'users', uid);

  const displayName = sanitizeDisplayName(user.displayName);
  const photoURL = sanitizeHttpsPhotoUrl(user.photoURL);

  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      await setDoc(profileRef, {
        uid,
        displayName,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (existing.displayName !== displayName || existing.photoURL !== photoURL) {
        await updateDoc(profileRef, {
          displayName,
          photoURL,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }

  // Only write private info when Google provides a verified email matching token
  if (user.email && user.emailVerified) {
    const infoPath = `users/${uid}/private/info`;
    const infoRef = doc(db, 'users', uid, 'private', 'info');
    try {
      const infoSnap = await getDoc(infoRef);
      if (!infoSnap.exists()) {
        await setDoc(infoRef, {
          uid,
          email: user.email,
          updatedAt: serverTimestamp(),
        });
      } else if (infoSnap.data().email !== user.email) {
        await updateDoc(infoRef, {
          email: user.email,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, infoPath);
    }
  }

  const subPath = `users/${uid}/private/subscription`;
  const subRef = doc(db, 'users', uid, 'private', 'subscription');
  try {
    const subSnap = await getDoc(subRef);
    if (!subSnap.exists()) {
      return { cloudSubscription: null };
    }
    return {
      cloudSubscription: mapFirestoreToSubscription(subSnap.data() as Record<string, unknown>),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, subPath);
  }
}

/**
 * Persists a full subscription activation, renewal, or reset to Firestore.
 */
export async function syncSubscriptionToCloud(
  uid: string,
  sub: SubscriptionState
): Promise<void> {
  const path = `users/${uid}/private/subscription`;
  const subRef = doc(db, 'users', uid, 'private', 'subscription');
  const payload = mapSubscriptionToFirestore(uid, sub);

  try {
    const snap = await getDoc(subRef);
    if (!snap.exists()) {
      await setDoc(subRef, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(subRef, {
        planId: payload.planId,
        startedAtMs: payload.startedAtMs,
        expiresAtMs: payload.expiresAtMs,
        tokensUsed: payload.tokensUsed,
        tokenLimit: payload.tokenLimit,
        promoCodeUsed: payload.promoCodeUsed,
        amountPaidInr: payload.amountPaidInr,
        paymentRef: payload.paymentRef,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Records a monotonic token usage increase on the user's cloud subscription.
 */
export async function syncTokensUsedToCloud(
  uid: string,
  nextTokensUsed: number
): Promise<void> {
  const rounded = Math.max(0, Math.round(nextTokensUsed));
  const path = `users/${uid}/private/subscription`;
  const subRef = doc(db, 'users', uid, 'private', 'subscription');

  try {
    await updateDoc(subRef, {
      tokensUsed: rounded,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
