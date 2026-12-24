import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { getAuthProviders, loginUser } from "../api";
import { oauthFeedback } from "../oauth-ui";
import { isTwoFactorRequired } from "../two-factor-api";
import { TwoFactorLogin } from "./TwoFactorLogin";
import { useNavigate, useSearchParams } from "react-router";
import { ApiError } from "@/services/api";
import type { SubmitEvent } from "react";
import { useAuth } from "../AuthContext";
import { isValidEmail } from "../email-validation";
import { passwordValidationError } from "../password-validation";

type LoginCardProps = { onSwitch: () => void; registeredEmail?: string };

type FormStatus = "idle" | "submitting" | "success";

export function LoginCard({ onSwitch, registeredEmail }: LoginCardProps) {
  const navigate = useNavigate();

  const { auth, setUser } = useAuth();
  const [params] = useSearchParams();
  const feedback = oauthFeedback(params.get("oauth"));

  const [email, setEmail] = useState(registeredEmail ?? "");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<FormStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  const [github, setGithub] = useState<boolean | null>(null);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getAuthProviders(controller.signal)
      .then(result => { if (!controller.signal.aborted) setGithub(result.github === true); })
      .catch(() => { if (!controller.signal.aborted) setGithub(false); });
    return () => controller.abort();
  }, []);

  function startGithub() {
    setRedirecting(true);
    window.location.assign("/api/v1/auth/oauth/github/start");
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();

    if (!isValidEmail(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    const passwordError = passwordValidationError(password);
    if (passwordError !== null) {
      setError(passwordError);
      return;
    }

    setStatus("submitting");

    try {
      const result = await loginUser({
        email: trimmedEmail,
        password,
      });
      setPassword("");
      if (isTwoFactorRequired(result)) {
        setStatus("idle");
        setEmail("");
        navigate("/?twoFactor=required", { replace: true });
        return;
      }
      setStatus("success");
      setUser(result);
      navigate("/dashboard");
    } catch (err) {
      setStatus("idle");

      if (err instanceof ApiError) {
        setError(err.message);
        return;
      }

      setError("Login failed. Please try again.");
    }
  }

  const isSubmitting = status === "submitting" || redirecting;

  if (params.get("twoFactor") === "required") {
    return <TwoFactorLogin />;
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="w-full max-w-100">
      <Card>
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
          {registeredEmail ? (
            <CardDescription role="status">Account created. Automatic sign-in failed. Please sign in below.</CardDescription>
          ) : (
            <CardDescription>Start using our platform.</CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex flex-col">
          <FieldGroup>
            <Field>
              <FieldLabel>Email</FieldLabel>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                disabled={isSubmitting}
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>Password</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                disabled={isSubmitting}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex flex-col">
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
          <div className="flex w-full items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting || github !== true || auth.status !== "anonymous"}
            className="w-full"
            onClick={startGithub}
          >
            {redirecting ? "Redirecting…" : "Continue with GitHub"}
          </Button>
          {github === false && <p className="text-xs text-muted-foreground">GitHub sign-in is currently unavailable. You can still sign in with email and password.</p>}
          {github === true && auth.status === "authenticated" && <p className="text-xs text-muted-foreground">Sign out before switching accounts.</p>}
          {feedback && !error && <p className="text-xs" role="status">{feedback}</p>}
          <CardAction>
            Don't have an account?
            <Button type="button" disabled={isSubmitting} onClick={onSwitch} variant="link">
              Sign up
            </Button>
          </CardAction>
          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </CardFooter>
      </Card>
    </form>
  );
}
