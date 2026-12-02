import { LegalLink } from "@/components/Footer";
import { ContactLink, LegalPage } from "@/components/LegalPage";

export default function Terms() {
  return (
    <LegalPage title="Terms of Service" updated="3 December 2026">
      <p>
        These terms describe the conditions for using ft_transcendence.
        Please read them and our <LegalLink to="/privacy">Privacy Policy</LegalLink>
        {" "}before creating an account or using the application.
      </p>

      <h2>1. What this service is</h2>
      <p>
        ft_transcendence is an educational project made by students at 42. It is
        provided as it is, to learn and to demonstrate what we built. It is not
        a commercial service.
      </p>

      <h2>2. Your account</h2>
      <ul>
        <li>
          You must provide a valid email address when creating an account.
          If you register using a password, choose a strong, unique password
          and keep it private.
        </li>
        <li>
          Where available, you may sign in using GitHub authentication.
          Use only a GitHub account that you are authorized to access.
          GitHub authentication is also subject to GitHub's own terms.
        </li>
        <li>
          Keep your authentication credentials secure. If you enable
          two-factor authentication, protect your authenticator secret
          and recovery codes. Do not share them with other users.
        </li>
        <li>
          You are responsible for protecting access to your account.
          Sign out on shared computers.
        </li>
        <li>
          Please choose a display name that is not offensive and does not
          impersonate someone else.
        </li>
      </ul>

      <h2>3. Acceptable use</h2>
      <ul>
        <li>
          Do not install or use the application to monitor a Docker environment
          you are not allowed to inspect.
        </li>
        <li>
          Do not try to break, overload or bypass the application, other
          accounts, or its protections.
        </li>
        <li>
          Do not post unlawful or abusive content. Do not disclose private
          or confidential information in incident titles and notes, which
          every signed-in user can read.
        </li>
        <li>
          Use direct messaging responsibly. Do not send spam, harass other
          users, impersonate others or distribute malicious content.
          Respect the privacy of other participants in your conversations.
        </li>
        <li>
          Do not disclose passwords, authentication tokens, recovery codes,
          infrastructure secrets or other sensitive information through
          messages or incident content.
        </li>
        <li>Do not upload an avatar you have no right to use.</li>
      </ul>

      <h2>4. Your content</h2>
      <p>
        You retain the rights you hold in the content you submit. By
        submitting content, you allow the application to store, process
        and display it as necessary to provide its functionality, as
        described in the <LegalLink to="/privacy">Privacy Policy</LegalLink>.
      </p>
      <p>
        Incident titles, notes and history are accessible to signed-in
        users. Incident notes cannot currently be edited or deleted by
        users once they are submitted.
      </p>
      <p>
        Direct messages are accessible through the application to their
        sender and recipient. Removing a friendship prevents new messages
        but does not erase existing conversation history. The current
        application does not provide direct message editing or deletion.
      </p>
      <p>
        Submit only content that you have the right to share. Do not use
        this educational application to store sensitive production data
        or confidential information that requires stronger protection.
      </p>

      <h2>5. No warranty, availability</h2>
      <p>
        The service may be slow, change or stop at any time, and data may be
        lost. We give no warranty of any kind, and we are not liable for damage
        caused by using the service, to the extent the law allows.
      </p>

      <h2>6. Ending your account</h2>
      <p>
        You can sign out and stop using the application at any time.
        Signing out does not delete your account or its associated data.
      </p>
      <p>
        The application does not currently provide self-service account
        deletion. Database relationships restrict the deletion of accounts
        referenced by incidents, incident history or direct messages.
        Requests concerning personal data or account deletion require
        individual review by the project maintainers.
      </p>
      <p>
        Contact a maintainer privately for account-specific requests.
        See our <LegalLink to="/privacy">Privacy Policy</LegalLink> for further
        information about data retention and your choices.
      </p>

      <h2>7. Changes</h2>
      <p>
        These terms may be updated as the project evolves. We update
        the date at the top when changes are made. Please review the
        current terms before continuing to use the application.
      </p>

      <h2>8. Contact</h2>
      <p>
        For general project questions, <ContactLink />. GitHub issues
        are public. Do not include personal information, credentials,
        private messages or account-specific data in an issue.
        For confidential requests, contact a project maintainer privately
        or ask how to arrange private contact without publishing personal
        information.
      </p>
    </LegalPage>
  );
}
