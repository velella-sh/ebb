# JVM lifecycle coverage

Use the distribution’s package URL with the JDK version reported by that distribution. For example, `check("pkg:generic/eclipse-temurin", "27.0.1")` reports March 2027, while `check("pkg:generic/amazon-corretto", "27.0.1")` reports April 2027. Month-level schedules retain month precision. The returned date is the last day of the reported month.

| Product | Identity | Published lifecycle evidence |
| --- | --- | --- |
| Eclipse Temurin | `pkg:generic/eclipse-temurin` | Feature releases with end-of-availability dates. LTS dates are minimum availability promises. [Adoptium support](https://adoptium.net/support/) |
| Amazon Corretto | `pkg:generic/amazon-corretto` | The end-of-life column covers each listed feature or LTS line. [Corretto support calendar](https://aws.amazon.com/corretto/faqs/) |
| Azul Zulu | `pkg:generic/azul-zulu` | Azul Core commercial support for JDK 8 and later listed lines. Legacy Java 6 and 7 have multiple support offers. [Azul support roadmap](https://www.azul.com/products/azul-support-roadmap/) |
| Microsoft Build of OpenJDK | `pkg:generic/microsoft-build-of-openjdk` | The earliest support targets are September 2027 for 11 and 17, September 2028 for 21, and September 2030 for 25. Microsoft may extend each target. The reader reports no coverage until a fixed cutoff is published. [Microsoft support roadmap](https://learn.microsoft.com/en-us/java/openjdk/support) |
| Oracle JDK | `pkg:generic/oracle-jdk` | Premier Support boundaries for listed LTS lines and individually dated feature releases. Extended and Sustaining Support have separate terms. [Oracle Java SE support roadmap](https://www.oracle.com/java/technologies/java-se-support-roadmap.html) |
| Oracle GraalVM in Java SE products | `pkg:generic/oracle-graalvm/java-se` | Oracle identifies JDK 24 as the final release included in Java SE products. The notice gives no cutoff date. GraalVM Community Edition and separate support offerings have their own policies. [Oracle Java SE support roadmap](https://www.oracle.com/java/technologies/java-se-support-roadmap.html) |
| BellSoft Liberica JDK | `pkg:generic/bellsoft-liberica` | Liberica commercial support dates from BellSoft’s roadmap. [BellSoft support](https://bell-sw.com/support/) |
| IBM Semeru Runtimes | `pkg:generic/ibm-semeru-runtime` | IBM’s published end-of-availability dates. The z/OS Certified Edition has separate withdrawal dates. [IBM Semeru support](https://www.ibm.com/support/pages/semeru-runtimes-support/) |
| Red Hat build of OpenJDK | `pkg:generic/redhat-build-of-openjdk` | The RHEL timetable supplies the ELS-1 deadline or the full-support deadline for lines with no ELS-1. Red Hat’s support for Temurin has its own timetable. [Red Hat OpenJDK policy](https://access.redhat.com/kb/1299013) |
| Kotlin | `pkg:maven/org.jetbrains.kotlin/kotlin-stdlib` | Security support for the JVM standard library starts with 2.4. The compiler and other Kotlin components have separate scope. [Kotlin release process](https://kotlinlang.org/docs/releases.html) |
| Gradle | `pkg:github/gradle/gradle` | Gradle identifies 7 and earlier as end of life for open-source fixes. The release page gives no cutoff day. [Gradle releases](https://gradle.org/releases/) |
| Apache Maven | `pkg:maven/org.apache.maven/maven` | Maven identifies 3.8.9 and earlier as end of life. The release history gives no cutoff day. [Maven Releases History](https://maven.apache.org/docs/history.html) |

Version ranges use the normalized JDK release numbers, such as `8.0.514` for Java 8 update 514. The identity `pkg:generic/java` retains its existing vendor-neutral coverage.

## Container tags

Docker Official Images definitions associate explicit major tags with Temurin, Corretto and Zulu release lines. Examples are `eclipse-temurin:27-jdk-alpine`, `amazoncorretto:27-al2023`, and `azul-zulu:17-jdk-alpine`. The results describe the packaged JDK’s maintenance timeline. Floating tags such as `latest` can change their JDK line. Maven and Gradle tags describe the build tool’s own version even when the image tag also names a JDK. See the [pinned image definitions](https://github.com/docker-library/official-images/tree/4487920cec492d70ce10bf7e1a5cf8a6fd463014/library).

The [JVM coverage measurement](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/jvm-runtimes.json) records source policies, catalog identities, rule counts, and other image candidates. The [endoflife.date catalog](https://endoflife.date/docs/api/v1/) supplies product identities for the measurement. Vendor policies and pinned image declarations supply the rule evidence.

## Replay

Run the importer with the shared importer kit, or replay the recorded responses in the offline test. The packed consumer test exercises the public `check()` API against the installed tarball.

```sh
npm run build
node dist/tools/importers/run.js jvm-vendors --out dist/ebb-jvm-drafts.json
node --test --test-name-pattern='jvm-vendors' dist/tests/importers/replay.test.js
node --test dist/tests/packed-runtime-lines.test.js
```
