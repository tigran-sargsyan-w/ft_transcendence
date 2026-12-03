import { ContactLink, LegalPage } from "@/components/LegalPage";

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="3 December 2026">
      <p>
        ft_transcendence is an educational project made by students at 42. It
        helps a team follow the state of a Docker environment and handle
        incidents together. This page explains what personal data the
        application keeps, who can see it and for how long. It is not legal
        advice.
      </p>
      <p>
        For general project questions, <ContactLink />. Issues are public:
        never include passwords, recovery codes, email addresses, private
        messages or other personal information. For account-specific requests,
        contact a project maintainer privately or ask how to arrange private
        contact without disclosing personal information in a public issue.
      </p>

      <h2>1. What we store about you</h2>
      <ul>
        <li>
          <strong>Account:</strong> your email address, display name, an
          optional avatar, and the dates your account was created and updated.
          For password-based accounts, we store an Argon2id hash of your
          password, never the password itself. The sign-up form uses your
          first and last name as your initial display name. Accounts created
          exclusively through GitHub do not have a local password.
        </li>
        <li>
          <strong>GitHub authentication:</strong> if you sign in with or connect
          GitHub, we store the provider name, your stable GitHub account
          identifier and the date the identity was linked. For a new GitHub
          account, we use your verified primary email address and GitHub
          username to create your local profile. GitHub access tokens are used
          temporarily by the server and are not persisted in our database or
          returned to the frontend.
        </li>
        <li>
          <strong>Two-factor authentication:</strong> if you enable 2FA, we
          store your encrypted authenticator secret, enrollment date, the last
          accepted authentication time step and hashed recovery-code
          verifiers. Pending authentication challenges are temporary and kept
          in server memory.
        </li>
        <li>
          <strong>Session:</strong> when you sign in, we store a hash of your
          session token with its creation and expiry dates in the database; the
          token itself is not stored there.
        </li>
        <li>
          <strong>Avatar:</strong> if you upload one, the image is kept in our
          database. It is re-encoded to WebP, which removes the metadata of the
          original file, and the application refuses files that are too large.
        </li>
        <li>
          <strong>Friends:</strong> friend requests you send or receive, the
          friendships you accept, and their dates.
        </li>
        <li>
          <strong>Direct messages:</strong> the content of messages you send
          or receive, sender and recipient identifiers, message identifiers
          and creation timestamps. Messages are stored in the database so
          conversation history remains available after reconnecting.
        </li>
        <li>
          <strong>Incidents:</strong> the titles, notes, severities, status
          changes and commander you set or are given, and the services
          concerned. Each entry keeps your user id and the time. Each change of
          a title, severity, status or commander is recorded in the incident
          history, and the previous value is kept in the database.
        </li>
      </ul>

      <h2>2. What other people can see</h2>
      <ul>
        <li>
          Every signed-in user can see your <strong>display name</strong> and
          your <strong>avatar</strong>, and can find you by searching for your
          display name. Choose a name you are comfortable sharing.
        </li>
        <li>
          Your <strong>email address</strong> is never shown to other users.
        </li>
        <li>
          Your <strong>friends</strong> (accepted requests only) can see
          whether you are online. This status is kept in the memory of the
          server only and is never written to the database. You appear online
          while you have at least one open connection, and offline a few
          seconds after the last one closes.
        </li>
        <li>
          <strong>Direct messages</strong> are accessible through the
          application only to the sender and recipient. Only accepted friends
          can send new messages to each other. Removing a friendship prevents
          new messages but does not erase existing conversation history.
          Messages are protected in transit by HTTPS but are not end-to-end
          encrypted. Authorized infrastructure operators may have database
          access for maintenance.
        </li>
        <li>
          <strong>
            Incidents and their notes are visible to every signed-in user
          </strong>
          , and new entries are sent live to authenticated clients
          subscribed to the incident room. Any signed-in user can name you as the commander of an
          incident; your name and avatar then appear in the incident lists.
          Anyone who can reach the application can create an account.
          Password-based registration does not verify ownership of the email
          address, while new GitHub accounts require a verified primary
          email from GitHub. All signed-in users can read incidents.
          Do not write anything private in incidents.
        </li>
        <li>
          <strong>Monitored environment:</strong> the application shows the
          state of the Docker environment it runs on (see section 5) to every
          signed-in user.
        </li>
      </ul>

      <h2>3. Cookies and third-party services</h2>
      <p>
        The application uses cookies necessary for authentication and security.
        They are HttpOnly, SameSite=Lax and Secure in our HTTPS deployment.
      </p>
      <ul>
        <li>
          <code>sid</code>: keeps you signed in. The default session lifetime
          is seven days.
        </li>
        <li>
          <code>__Host-ft_oauth</code>: binds a temporary GitHub authorization
          flow to your browser. It expires after five minutes.
        </li>
        <li>
          <code>__Host-ft_2fa</code>: identifies a temporary two-factor
          authentication challenge. It expires after five minutes.
        </li>
      </ul>
      <p>
        GitHub is an external authentication provider. If you choose GitHub
        authentication or account linking, your browser is redirected to
        GitHub and our server communicates with the GitHub API. GitHub
        processes information under its own privacy policy.
      </p>
      <p>
        The monitoring dashboards (Grafana, under /grafana/) are intended
        for authorized operators, have no public sign-up and use their own
        authentication cookies. Our application does not use advertising,
        tracking or analytics services. Application fonts are served locally.
      </p>

      <h2>4. IP addresses and logs</h2>
      <p>
        To limit abuse (for example repeated login attempts), the application
        counts requests per IP address in its memory only. These counters are
        not written to the database and disappear when the application
        restarts.
      </p>
      <p>
        The web server in front of the application keeps technical access logs:
        the time, the client IP address, the response status, the size of the
        response and how long it took. It is set up so that the address you
        request, your cookies and the content of your requests are not written
        to them. For some requests, for example those that its firewall blocks
        or finds suspicious, it keeps a minimal record (the time, the client IP
        address and technical identifiers), without request headers or
        contents. Serious server errors are logged as well and may contain more
        detail. The application itself also writes its error messages to its
        own container logs, and the database server keeps its own container
        logs, which can contain data from failed requests (for example an email
        address that is already registered). These
        logs are retained locally by the deployment for technical diagnosis
        and security purposes. Their retention depends on the container logging
        configuration and maintenance procedures. The current deployment does
        not configure an external log aggregation service.
      </p>

      <h2>5. Data about monitored environments</h2>
      <p>
        The application monitors one Docker environment: the Docker engine of
        the machine it runs on. It lists the containers there, including
        containers unrelated to this project, and shows every signed-in user the
        service names, the Compose project, the images, the published ports, the
        networks, the volume names and the health status. It does not forward
        or store environment variables or command lines, and the host path of a
        bind mount is hidden.
      </p>

      <h2>6. How long we keep data</h2>
      <ul>
        <li>
          Sessions expire after seven days by default, or end earlier
          when you sign out or they are revoked. An expired session is deleted
          when it is next presented. Unused expired session records may remain
          in the database because there is no scheduled session purge.
        </li>
        <li>Your avatar is kept until you replace or delete it.</li>
        <li>
          A friendship is removed when either of you removes it, and a pending
          request can be cancelled or declined.
        </li>
        <li>
          Direct messages and their history are retained after friendship
          removal. The current application does not offer message editing,
          deletion or automatic message expiration.
        </li>
        <li>
          Linked GitHub identities remain associated with the account until
          successfully disconnected or removed with the account.
        </li>
        <li>
          Two-factor credentials are retained while 2FA is enabled.
          Recovery-code verifiers are removed when consumed, replaced or
          invalidated by disabling 2FA.
        </li>
        <li>
          Technical log retention depends on the logging configuration and
          maintenance procedures described in section 4.
        </li>
        <li>
          Accounts, incidents and their history are stored persistently.
          Stopping or restarting the application does not erase this data.
          No general automated deletion schedule is currently implemented.
        </li>
      </ul>

      <h2>7. Your choices and data requests</h2>
      <p>
        You can sign out, change your display name, replace or remove your
        avatar, manage friendships and configure two-factor authentication
        through the application. You can also manage linked GitHub
        authentication where your remaining sign-in methods permit it.
      </p>
      <p>
        To request access to your personal data, correction or deletion,
        contact a project maintainer privately. Do not publish identifying
        information or credentials in GitHub issues. Your identity must be
        verified before account-specific information is disclosed.
      </p>
      <p>
        The current application does not provide self-service account deletion
        or automated data export. Database relationships currently restrict
        deletion of accounts referenced by incidents, incident history or
        direct messages. Such requests require individual review by the
        maintainers. These technical limitations do not remove any rights
        available to you under applicable law.
      </p>

      <h2>8. Security</h2>
      <p>
        Passwords and recovery-code verifiers are protected using Argon2id.
        Two-factor authenticator secrets are encrypted using AES-256-GCM,
        with encryption keys managed through HashiCorp Vault. The application
        uses HTTPS, server-side sessions, access controls and a web
        application firewall.
      </p>
      <p>
        No system is perfectly secure. Use a unique password if you have a
        password-based account, enable two-factor authentication where
        possible, and keep recovery codes somewhere private and secure.
      </p>

      <h2>9. Changes</h2>
      <p>If we change this page, we update the date at the top.</p>
    </LegalPage>
  );
}
