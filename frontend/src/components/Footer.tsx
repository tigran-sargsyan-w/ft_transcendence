import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { shouldReturnToTwoFactor } from "@/features/auth/legal-navigation";

interface LegalLinkProps {
  to: "/privacy" | "/terms";
  children: ReactNode;
  className?: string;
}

export function LegalLink({
  to,
  children,
  className = "",
}: LegalLinkProps) {
  const location = useLocation();

  return (
    <Link
      to={to}
      state={
        shouldReturnToTwoFactor(location)
          ? { returnToTwoFactor: true }
          : undefined
      }
      className={`rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${className}`}
    >
      {children}
    </Link>
  );
}

export function Footer() {
  return (
    <footer className="border-t px-4 py-4 text-sm text-muted-foreground">
      <nav
        aria-label="Legal"
        className="flex flex-wrap justify-center gap-x-6 gap-y-2"
      >
        <LegalLink
          to="/privacy"
          className="hover:text-foreground hover:underline"
        >
          Privacy Policy
        </LegalLink>
        <LegalLink
          to="/terms"
          className="hover:text-foreground hover:underline"
        >
          Terms of Service
        </LegalLink>
      </nav>
    </footer>
  );
}
