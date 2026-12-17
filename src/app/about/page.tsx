import { DEVELOPER, getAboutContent, LICENCE_ANCHOR } from "@/server/queries/about";
import { PageHeader } from "@/ui/PageHeader";
import styles from "./about.module.css";

export default function AboutPage() {
  const { version, readmeHtml, licence } = getAboutContent();

  return (
    <>
      <PageHeader title="About" intro="One portfolio, multiple perspectives, shared resources." />

      <dl className={styles.credits}>
        <div>
          <dt>Developed by</dt>
          <dd>{DEVELOPER}</dd>
        </div>
        <div>
          <dt>Version</dt>
          <dd>{version}</dd>
        </div>
        <div>
          <dt>Licence</dt>
          <dd>
            <a href={`#${LICENCE_ANCHOR}`}>MIT</a>, free and open source
          </dd>
        </div>
        <div>
          <dt>Runs</dt>
          <dd>On this computer, offline</dd>
        </div>
      </dl>

      {/* The README is the repo's own file, rendered on the server by renderReadme: no user input reaches it. */}
      <article className={styles.manual} aria-label="User manual" dangerouslySetInnerHTML={{ __html: readmeHtml }} />

      <section className={styles.licence} aria-labelledby={LICENCE_ANCHOR}>
        <h2 id={LICENCE_ANCHOR}>MIT licence</h2>
        <pre>{licence}</pre>
      </section>
    </>
  );
}
