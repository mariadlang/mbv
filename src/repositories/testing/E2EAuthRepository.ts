import type { UserAccess } from "@/src/domain/access";
import type { AccountPreferences, AccountUser, AuthRepository } from "@/src/repositories/interfaces/AuthRepository";
import { LEGAL_VERSION } from "@/src/lib/legalConfig";

const user: AccountUser = { id: "e2e-user", email: "e2e@mybestversion.test", displayName: "María", emailVerified: true, emailVerifiedAt: new Date().toISOString(), legalVersion: LEGAL_VERSION, termsAcceptedAt: new Date().toISOString(), dataProcessingAcceptedAt: new Date().toISOString(), adultDeclaredAt: new Date().toISOString(), marketingConsent: false, onboardingCompleted: false };
const access: UserAccess = {
  userId: user.id,
  email: user.email,
  displayName: user.displayName,
  role: "user",
  accessStatus: "paid_monthly",
  subscriptionStatus: "active",
  trialStartedAt: null,
  trialEndsAt: null,
  serverNow: new Date().toISOString(),
  eligibilityStatus: null,
  planInterval: "monthly",
  premiumSource: "paid_subscription",
  campaignKey: null,
  currentStreakDays: 0,
  eligibleAt: null,
  currentPeriodStartsAt: new Date().toISOString(),
  currentPeriodEndsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  nextPaymentAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  cancelAtPeriodEnd: false,
};

export class E2EAuthRepository implements AuthRepository {
  private preferences: AccountPreferences = { locale: "es", tutorialCompleted: true };
  private signedIn = true;
  private listeners = new Set<(user: AccountUser | null) => void>();
  constructor() {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("e2e-auth") === "signed-out") {
      this.signedIn = false;
    }
  }
  isConfigured() { return true; }
  async getCurrentUser() { return this.signedIn ? user : null; }
  async getAccessToken() { return typeof window !== "undefined" && (new URLSearchParams(window.location.search).has("e2e-admin") || window.sessionStorage.getItem("mbv-e2e-admin") === "1") ? "e2e-admin" : "e2e-user"; }
  onAuthChange(callback: (user: AccountUser | null) => void) { this.listeners.add(callback); return () => this.listeners.delete(callback); }
  async signUp() {
    this.signedIn = true;
    this.listeners.forEach((listener) => listener(user));
    return { emailVerificationRequired: false };
  }
  async signIn() { this.signedIn = true; this.listeners.forEach((listener) => listener(user)); }
  async signInWithGoogle() {}
  async signInWithMagicLink() {}
  async signOut() { this.signedIn = false; this.listeners.forEach((listener) => listener(null)); }
  async requestPasswordReset() {}
  async updatePassword() { throw new Error("PASSWORD_RECOVERY_REQUIRES_NORMAL_AUTH"); }
  async acceptLegal(input: Parameters<AuthRepository["acceptLegal"]>[0]) { user.legalVersion = input.legalVersion; user.termsAcceptedAt = input.termsAcceptedAt; user.dataProcessingAcceptedAt = input.dataProcessingAcceptedAt; user.adultDeclaredAt = input.adultDeclaredAt; user.marketingConsent = input.marketingConsent; return user; }
  async markOnboardingCompleted() { user.onboardingCompleted = true; return user; }
  async getOrStartAccess() {
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const isAdmin = Boolean(params?.has("e2e-admin") || (typeof window !== "undefined" && window.sessionStorage.getItem("mbv-e2e-admin") === "1"));
    const requestedAccess = params?.get("e2e-access")
      ?? (typeof window !== "undefined" ? window.sessionStorage.getItem("mbv-e2e-access") : null);
    if ((requestedAccess === "free" || requestedAccess === "trial_expired") && !isAdmin) {
      if (typeof window !== "undefined") window.sessionStorage.setItem("mbv-e2e-access", requestedAccess);
      return {
        ...access, accessStatus: requestedAccess, subscriptionStatus: "none" as const,
        planInterval: null, premiumSource: null, currentPeriodStartsAt: null, currentPeriodEndsAt: null, nextPaymentAt: null,
      } satisfies UserAccess;
    }
    const isLegacyTrial = requestedAccess === "trial";
    const isRewardTrial = requestedAccess === "reward-trial";
    if (typeof window !== "undefined") {
      if (isAdmin) window.sessionStorage.setItem("mbv-e2e-admin", "1");
      if (isLegacyTrial || isRewardTrial) {
        window.sessionStorage.setItem("mbv-e2e-access", isRewardTrial ? "reward-trial" : "trial");
      }
    }
    if ((isLegacyTrial || isRewardTrial) && !isAdmin) {
      const now = new Date();
      if (isLegacyTrial) {
        return {
          ...access,
          accessStatus: "trial" as const,
          subscriptionStatus: "none" as const,
          premiumSource: "legacy" as const,
          planInterval: null,
          trialStartedAt: now.toISOString(),
          trialEndsAt: new Date(now.getTime() + 15 * 86_400_000).toISOString(),
          serverNow: now.toISOString(),
        };
      }
      return {
        ...access,
        accessStatus: "trial_active" as const,
        subscriptionStatus: "none" as const,
        premiumSource: "promotional_trial" as const,
        planInterval: null,
        trialStartedAt: now.toISOString(),
        trialEndsAt: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
        serverNow: now.toISOString(),
      };
    }
    return { ...access, role: isAdmin ? "superadmin" as const : "user" as const };
  }
  async getMyCommercialPlan() { return this.getOrStartAccess(); }
  async recordCommercialActivity() {
    return {
      localDate: new Date().toISOString().slice(0, 10),
      timezone: "America/Bogota",
      recorded: true,
      currentStreakDays: 1,
      eligibilityStatus: "tracking" as const,
      accessStatus: "free" as const,
      periodStartedOn: null,
      periodEndedOn: null,
    };
  }
  async getPreferences() {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("first-run")) {
      return { ...this.preferences, tutorialCompleted: false };
    }
    if (typeof window !== "undefined") {
      try {
        const stored = JSON.parse(window.localStorage.getItem("mbv-ui-preferences") ?? "null")?.state;
        if (stored?.language === "en" || stored?.language === "es") this.preferences.locale = stored.language;
      } catch { /* E2E keeps its in-memory fallback when storage is unavailable. */ }
    }
    return this.preferences;
  }
  async updatePreferences(input: Partial<AccountPreferences>) {
    this.preferences = { ...this.preferences, ...input };
    return this.preferences;
  }
}
