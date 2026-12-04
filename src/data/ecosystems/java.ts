// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "java" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "java.jdk.end-of-support-9-10",
    ecosystem: "java",
    purl: "pkg:generic/java",
    vers: "vers:semver/>=9.0.0|<11.0.0",
    event: "end-of-support",
    title: "Java 9 and 10 are no longer supported",
    summary:
      "The Oracle Java SE Support Roadmap lists Java 9 and 10 as non-LTS releases whose Premier Support ended between March 2018 and September 2018. It says a previous non-LTS release is superseded once a new feature release is made available.",
    severity: "high",
    replacement: "Java 25 (LTS) or later",
    replacements: [
      {
        purl: "pkg:generic/java",
        name: "Java 25 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=25.0.0|<26.0.0",
        note: "Oracle lists this as an LTS line, with Premier Support through September 2030. Follow the lifecycle and terms of your JDK distribution.",
      },
    ],
    sources: [
      {
        title: "Oracle Java SE Support Roadmap",
        url: "https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the JDK in the build files, the version pin files, CI, and container images on one supported release; a long-term-support release avoids repeating this migration every six months.",
        "Check that the Gradle or Maven version in the project can run on the target JDK (the Gradle compatibility matrix lists the supported Java versions).",
        "A compile level (`maven.compiler.release`, `sourceCompatibility`) is not the JDK that runs the code: lower it only if the code must still run on an older runtime.",
      ],
      steps: [
        {
          id: "update-jdk-declaration",
          title: "Move the reported declaration to a supported JDK",
          instructions:
            "Change the reported version to a long-term-support release (see the replacement) in the build file or the version pin file.",
          targets: "declaration",
        },
        {
          id: "align-jdk-surfaces",
          title: "Align the other JDK declarations",
          instructions:
            "Update every other pom.xml, Gradle toolchain, `.java-version`, `.sdkmanrc`, `.tool-versions`, CI JDK setup, and container base image that names the old release, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project on the new JDK with the wrapper the project uses.",
        },
        {
          command: "java -version",
          purpose: "Confirm the JDK on the path (or the one the toolchain selects) is the intended release.",
        },
      ],
    },
  },
  {
    id: "java.jdk.end-of-support-12-16",
    ecosystem: "java",
    purl: "pkg:generic/java",
    vers: "vers:semver/>=12.0.0|<17.0.0",
    event: "end-of-support",
    title: "Java 12 to 16 are no longer supported",
    summary:
      "The Oracle Java SE Support Roadmap lists Java 12 to 16 as non-LTS releases whose Premier Support ended between September 2019 and September 2021. It says a previous non-LTS release is superseded once a new feature release is made available. The Eclipse Temurin support page lists Java 16 as EOSL, with end of availability in September 2021.",
    severity: "high",
    replacement: "Java 25 (LTS) or later",
    replacements: [
      {
        purl: "pkg:generic/java",
        name: "Java 25 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=25.0.0|<26.0.0",
        note: "Oracle lists this as an LTS line, with Premier Support through September 2030. Follow the lifecycle and terms of your JDK distribution.",
      },
    ],
    sources: [
      {
        title: "Oracle Java SE Support Roadmap",
        url: "https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        archivedAt: "2026-10-17",
      },
      {
        title: "Eclipse Temurin support",
        url: "https://adoptium.net/support/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://adoptium.net/support/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the JDK in the build files, the version pin files, CI, and container images on one supported release; a long-term-support release avoids repeating this migration every six months.",
        "Check that the Gradle or Maven version in the project can run on the target JDK (the Gradle compatibility matrix lists the supported Java versions).",
        "A compile level (`maven.compiler.release`, `sourceCompatibility`) is not the JDK that runs the code: lower it only if the code must still run on an older runtime.",
      ],
      steps: [
        {
          id: "update-jdk-declaration",
          title: "Move the reported declaration to a supported JDK",
          instructions:
            "Change the reported version to a long-term-support release (see the replacement) in the build file or the version pin file.",
          targets: "declaration",
        },
        {
          id: "align-jdk-surfaces",
          title: "Align the other JDK declarations",
          instructions:
            "Update every other pom.xml, Gradle toolchain, `.java-version`, `.sdkmanrc`, `.tool-versions`, CI JDK setup, and container base image that names the old release, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project on the new JDK with the wrapper the project uses.",
        },
        {
          command: "java -version",
          purpose: "Confirm the JDK on the path (or the one the toolchain selects) is the intended release.",
        },
      ],
    },
  },
  {
    id: "java.jdk.end-of-support-18-20",
    ecosystem: "java",
    purl: "pkg:generic/java",
    vers: "vers:semver/>=18.0.0|<21.0.0",
    event: "end-of-support",
    title: "Java 18 to 20 are no longer supported",
    summary:
      "The Oracle Java SE Support Roadmap lists Java 18 to 20 as non-LTS releases whose Premier Support ended between September 2022 and September 2023. It says a previous non-LTS release is superseded once a new feature release is made available. The Eclipse Temurin support page lists Java 18, 19, and 20 as EOSL, with end of availability in September 2022, March 2023, and September 2023.",
    severity: "high",
    replacement: "Java 25 (LTS) or later",
    replacements: [
      {
        purl: "pkg:generic/java",
        name: "Java 25 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=25.0.0|<26.0.0",
        note: "Oracle lists this as an LTS line, with Premier Support through September 2030. Follow the lifecycle and terms of your JDK distribution.",
      },
    ],
    sources: [
      {
        title: "Oracle Java SE Support Roadmap",
        url: "https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        archivedAt: "2026-10-17",
      },
      {
        title: "Eclipse Temurin support",
        url: "https://adoptium.net/support/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://adoptium.net/support/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the JDK in the build files, the version pin files, CI, and container images on one supported release; a long-term-support release avoids repeating this migration every six months.",
        "Check that the Gradle or Maven version in the project can run on the target JDK (the Gradle compatibility matrix lists the supported Java versions).",
        "A compile level (`maven.compiler.release`, `sourceCompatibility`) is not the JDK that runs the code: lower it only if the code must still run on an older runtime.",
      ],
      steps: [
        {
          id: "update-jdk-declaration",
          title: "Move the reported declaration to a supported JDK",
          instructions:
            "Change the reported version to a long-term-support release (see the replacement) in the build file or the version pin file.",
          targets: "declaration",
        },
        {
          id: "align-jdk-surfaces",
          title: "Align the other JDK declarations",
          instructions:
            "Update every other pom.xml, Gradle toolchain, `.java-version`, `.sdkmanrc`, `.tool-versions`, CI JDK setup, and container base image that names the old release, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project on the new JDK with the wrapper the project uses.",
        },
        {
          command: "java -version",
          purpose: "Confirm the JDK on the path (or the one the toolchain selects) is the intended release.",
        },
      ],
    },
  },
  {
    id: "java.jdk.end-of-support-22-24",
    ecosystem: "java",
    purl: "pkg:generic/java",
    vers: "vers:semver/>=22.0.0|<25.0.0",
    event: "end-of-support",
    title: "Java 22 to 24 are no longer supported",
    summary:
      "The Oracle Java SE Support Roadmap lists Java 22 to 24 as non-LTS releases whose Premier Support ended between September 2024 and September 2025. It says a previous non-LTS release is superseded once a new feature release is made available. The Eclipse Temurin support page lists Java 22, 23, and 24 as EOSL, with end of availability in September 2024, March 2025, and September 2025.",
    severity: "high",
    replacement: "Java 25 (LTS) or later",
    replacements: [
      {
        purl: "pkg:generic/java",
        name: "Java 25 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=25.0.0|<26.0.0",
        note: "Oracle lists this as an LTS line, with Premier Support through September 2030. Follow the lifecycle and terms of your JDK distribution.",
      },
    ],
    sources: [
      {
        title: "Oracle Java SE Support Roadmap",
        url: "https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        archivedAt: "2026-10-17",
      },
      {
        title: "Eclipse Temurin support",
        url: "https://adoptium.net/support/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://adoptium.net/support/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the JDK in the build files, the version pin files, CI, and container images on one supported release; a long-term-support release avoids repeating this migration every six months.",
        "Check that the Gradle or Maven version in the project can run on the target JDK (the Gradle compatibility matrix lists the supported Java versions).",
        "A compile level (`maven.compiler.release`, `sourceCompatibility`) is not the JDK that runs the code: lower it only if the code must still run on an older runtime.",
      ],
      steps: [
        {
          id: "update-jdk-declaration",
          title: "Move the reported declaration to a supported JDK",
          instructions:
            "Change the reported version to a long-term-support release (see the replacement) in the build file or the version pin file.",
          targets: "declaration",
        },
        {
          id: "align-jdk-surfaces",
          title: "Align the other JDK declarations",
          instructions:
            "Update every other pom.xml, Gradle toolchain, `.java-version`, `.sdkmanrc`, `.tool-versions`, CI JDK setup, and container base image that names the old release, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project on the new JDK with the wrapper the project uses.",
        },
        {
          command: "java -version",
          purpose: "Confirm the JDK on the path (or the one the toolchain selects) is the intended release.",
        },
      ],
    },
  },
  {
    id: "java.jdk.end-of-support-26",
    ecosystem: "java",
    purl: "pkg:generic/java",
    vers: "vers:semver/>=26.0.0|<27.0.0",
    event: "end-of-support",
    title: "Java 26 is no longer supported",
    summary:
      "The Oracle Java SE Support Roadmap lists Java 26 as a non-LTS release whose Premier Support ended in September 2026. It says a previous non-LTS release is superseded once a new feature release is made available. The Eclipse Temurin support page lists Java 26 as EOSL, with end of availability in September 2026.",
    severity: "high",
    replacement: "Java 25 (LTS) or later",
    replacements: [
      {
        purl: "pkg:generic/java",
        name: "Java 27",
        kind: "upgrade",
        vers: "vers:semver/>=27.0.0|<28.0.0",
        note: "Java 27 is the next supported line. Oracle lists Premier Support through March 2027. Check your JDK distribution’s schedule.",
      },
    ],
    sources: [
      {
        title: "Oracle Java SE Support Roadmap",
        url: "https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
        archivedAt: "2026-10-17",
      },
      {
        title: "Eclipse Temurin support",
        url: "https://adoptium.net/support/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://adoptium.net/support/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the JDK in the build files, the version pin files, CI, and container images on one supported release; a long-term-support release avoids repeating this migration every six months.",
        "Check that the Gradle or Maven version in the project can run on the target JDK (the Gradle compatibility matrix lists the supported Java versions).",
        "A compile level (`maven.compiler.release`, `sourceCompatibility`) is not the JDK that runs the code: lower it only if the code must still run on an older runtime.",
      ],
      steps: [
        {
          id: "update-jdk-declaration",
          title: "Move the reported declaration to a supported JDK",
          instructions:
            "Change the reported version to a long-term-support release (see the replacement) in the build file or the version pin file.",
          targets: "declaration",
        },
        {
          id: "align-jdk-surfaces",
          title: "Align the other JDK declarations",
          instructions:
            "Update every other pom.xml, Gradle toolchain, `.java-version`, `.sdkmanrc`, `.tool-versions`, CI JDK setup, and container base image that names the old release, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project on the new JDK with the wrapper the project uses.",
        },
        {
          command: "java -version",
          purpose: "Confirm the JDK on the path (or the one the toolchain selects) is the intended release.",
        },
      ],
    },
  },
  {
    id: "java.maven.mysql.mysql-connector-java.relocated",
    ecosystem: "java",
    purl: "pkg:maven/mysql/mysql-connector-java",
    vers: "vers:maven/>=8.0.31",
    event: "deprecated",
    title: "mysql:mysql-connector-java has moved to com.mysql:mysql-connector-j",
    summary:
      'The POM of mysql:mysql-connector-java 8.0.33 declares a relocation to com.mysql:mysql-connector-j. Its message says: "MySQL Connector/J artifacts moved to reverse-DNS compliant Maven 2+ coordinates."',
    severity: "medium",
    replacement: "com.mysql:mysql-connector-j",
    replacements: [
      { purl: "pkg:maven/com.mysql/mysql-connector-j", name: "com.mysql:mysql-connector-j", kind: "successor" },
    ],
    sources: [
      {
        title: "mysql:mysql-connector-java 8.0.33 POM on Maven Central",
        url: "https://repo1.maven.org/maven2/mysql/mysql-connector-java/8.0.33/mysql-connector-java-8.0.33.pom",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://repo1.maven.org/maven2/mysql/mysql-connector-java/8.0.33/mysql-connector-java-8.0.33.pom",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["codex-agent", "arminazimi"],
      method: "imported",
      importer: "java-2",
    },
    usage: [
      { kind: "import", language: "java", module: "com.mysql" },
      { kind: "import", language: "kotlin", module: "com.mysql" },
    ],
    migration: {
      constraints: [
        "Replace mysql:mysql-connector-java with com.mysql:mysql-connector-j; the relocation in the artifact's POM names the new coordinates, so keep the version unless you intend to upgrade it.",
        "Update every module and dependency-management block that names the old coordinates, and remove exclusions that mention them.",
      ],
      steps: [
        {
          id: "change-coordinates",
          title: "Change the dependency coordinates",
          instructions:
            "Replace the reported `mysql:mysql-connector-java` dependency with `com.mysql:mysql-connector-j`.",
          targets: "declaration",
        },
        {
          id: "align-dependency-surfaces",
          title: "Align other declarations",
          instructions:
            "Update every other pom.xml, Gradle build file, version catalog, and BOM override that names the old coordinates.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B dependency:tree || ./gradlew dependencies",
          purpose: "Confirm the old coordinates are gone from the resolved dependency graph.",
        },
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project with the new coordinates.",
        },
      ],
    },
  },
  {
    id: "java.maven.org.slf4j.slf4j-log4j12.relocated",
    ecosystem: "java",
    purl: "pkg:maven/org.slf4j/slf4j-log4j12",
    vers: "vers:maven/>=2.0.13",
    event: "deprecated",
    title: "org.slf4j:slf4j-log4j12 has moved to org.slf4j:slf4j-reload4j",
    summary: "The POM of org.slf4j:slf4j-log4j12 2.1.0-alpha1 declares a relocation to org.slf4j:slf4j-reload4j.",
    severity: "medium",
    replacement: "org.slf4j:slf4j-reload4j",
    replacements: [{ purl: "pkg:maven/org.slf4j/slf4j-reload4j", name: "org.slf4j:slf4j-reload4j", kind: "successor" }],
    sources: [
      {
        title: "org.slf4j:slf4j-log4j12 2.1.0-alpha1 POM on Maven Central",
        url: "https://repo1.maven.org/maven2/org/slf4j/slf4j-log4j12/2.1.0-alpha1/slf4j-log4j12-2.1.0-alpha1.pom",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://repo1.maven.org/maven2/org/slf4j/slf4j-log4j12/2.1.0-alpha1/slf4j-log4j12-2.1.0-alpha1.pom",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["codex-agent", "arminazimi"],
      method: "imported",
      importer: "java-2",
    },
    usage: [
      { kind: "import", language: "java", module: "org.apache.log4j" },
      { kind: "import", language: "kotlin", module: "org.apache.log4j" },
      { kind: "import", language: "java", module: "org.slf4j.impl" },
      { kind: "import", language: "kotlin", module: "org.slf4j.impl" },
    ],
    migration: {
      constraints: [
        "Replace org.slf4j:slf4j-log4j12 with org.slf4j:slf4j-reload4j; the relocation in the artifact's POM names the new coordinates, so keep the version unless you intend to upgrade it.",
        "Update every module and dependency-management block that names the old coordinates, and remove exclusions that mention them.",
      ],
      steps: [
        {
          id: "change-coordinates",
          title: "Change the dependency coordinates",
          instructions: "Replace the reported `org.slf4j:slf4j-log4j12` dependency with `org.slf4j:slf4j-reload4j`.",
          targets: "declaration",
        },
        {
          id: "align-dependency-surfaces",
          title: "Align other declarations",
          instructions:
            "Update every other pom.xml, Gradle build file, version catalog, and BOM override that names the old coordinates.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B dependency:tree || ./gradlew dependencies",
          purpose: "Confirm the old coordinates are gone from the resolved dependency graph.",
        },
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project with the new coordinates.",
        },
      ],
    },
  },
  {
    id: "java.maven.org.hibernate.hibernate-entitymanager.relocated",
    ecosystem: "java",
    purl: "pkg:maven/org.hibernate/hibernate-entitymanager",
    vers: "vers:maven/>=6.0.0.Alpha3",
    event: "deprecated",
    title: "org.hibernate:hibernate-entitymanager has moved to org.hibernate.orm:hibernate-entitymanager",
    summary:
      "The POM of org.hibernate:hibernate-entitymanager 6.0.0.Alpha7 declares a relocation to org.hibernate.orm:hibernate-entitymanager.",
    severity: "medium",
    replacement: "org.hibernate.orm:hibernate-entitymanager",
    replacements: [
      {
        purl: "pkg:maven/org.hibernate.orm/hibernate-entitymanager",
        name: "org.hibernate.orm:hibernate-entitymanager",
        kind: "successor",
      },
    ],
    sources: [
      {
        title: "org.hibernate:hibernate-entitymanager 6.0.0.Alpha7 POM on Maven Central",
        url: "https://repo1.maven.org/maven2/org/hibernate/hibernate-entitymanager/6.0.0.Alpha7/hibernate-entitymanager-6.0.0.Alpha7.pom",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://repo1.maven.org/maven2/org/hibernate/hibernate-entitymanager/6.0.0.Alpha7/hibernate-entitymanager-6.0.0.Alpha7.pom",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["codex-agent", "arminazimi"],
      method: "imported",
      importer: "java-2",
    },
    migration: {
      constraints: [
        "Replace org.hibernate:hibernate-entitymanager with org.hibernate.orm:hibernate-entitymanager; the relocation in the artifact's POM names the new coordinates, so keep the version unless you intend to upgrade it.",
        "Update every module and dependency-management block that names the old coordinates, and remove exclusions that mention them.",
      ],
      steps: [
        {
          id: "change-coordinates",
          title: "Change the dependency coordinates",
          instructions:
            "Replace the reported `org.hibernate:hibernate-entitymanager` dependency with `org.hibernate.orm:hibernate-entitymanager`.",
          targets: "declaration",
        },
        {
          id: "align-dependency-surfaces",
          title: "Align other declarations",
          instructions:
            "Update every other pom.xml, Gradle build file, version catalog, and BOM override that names the old coordinates.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B dependency:tree || ./gradlew dependencies",
          purpose: "Confirm the old coordinates are gone from the resolved dependency graph.",
        },
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project with the new coordinates.",
        },
      ],
    },
  },
  {
    id: "java.maven.spring-boot.legacy-1x.end-of-support",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=1.0.0|<2.0.0",
    event: "end-of-support",
    title: "Spring Boot 1.x is out of open-source support",
    summary:
      "Spring Boot 1.x has reached the end of its open-source support lifecycle. Upgrade to a supported Spring Boot 4.x line; assess the 1.x-to-4.x migration in stages because it crosses multiple major releases. Commercial support availability is separate from community OSS support.",
    severity: "high",
    replacement: "Spring Boot 4.1.x",
    replacements: [
      {
        purl: "pkg:maven/org.springframework.boot/spring-boot",
        name: "Spring Boot 4.1.x",
        kind: "upgrade",
        vers: "vers:maven/>=4.1.0|<4.2.0-alpha",
        note: "Use a current GA 4.1 patch with Java 17 or later. Follow Spring's staged upgrade guidance.",
      },
    ],
    sources: [
      {
        title: "Spring Boot 1.x end-of-life announcement",
        url: "https://spring.io/blog/2019/08/06/it-is-time-goodbye-spring-boot-1-x/",
        accessedAt: "2026-12-04",
      },
      {
        title: "Spring Boot 4.1 support dates",
        url: "https://api.spring.io/projects/spring-boot/generations/4.1.x",
        accessedAt: "2026-12-04",
      },
    ],
    provenance: {
      observedAt: "2026-10-25",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["codex-agent", "Aaqibhafeezkhan"],
      method: "manual",
    },
    migration: {
      constraints: [
        "This finding describes open-source support, not whether a commercial support contract exists.",
        "Do not jump directly across several major versions without reviewing each intervening migration guide and compatibility requirements.",
      ],
      steps: [
        {
          id: "plan-spring-boot-upgrade",
          title: "Plan the major-version upgrade",
          instructions:
            "Inventory Spring Boot, Spring Framework, Java, build-tool, and managed dependency versions. Read each Spring Boot migration guide between the current version and the selected 4.x target.",
          targets: "declaration",
        },
        {
          id: "align-spring-boot-declarations",
          title: "Align Spring Boot declarations",
          instructions:
            "Update the Spring Boot dependency, parent/BOM, plugin, and related build declarations consistently, then resolve and remove obsolete configuration using the migration guides.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and run the project's tests after the staged upgrade.",
        },
        {
          command: "./mvnw -B dependency:tree || ./gradlew dependencies",
          purpose: "Review the resolved Spring dependency graph for mixed or obsolete versions.",
        },
      ],
    },
  },
  {
    id: "java.maven.spring-boot.legacy-2x.end-of-support",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.0.0|<3.0.0",
    event: "end-of-support",
    title: "Spring Boot 2.x is out of open-source support",
    summary:
      "Spring Boot 2.x no longer receives regular open-source releases. Spring Boot 2.7 had an extended commercial support period, which is distinct from community OSS support. Upgrade to a supported Spring Boot 4.x line and follow the 2.x-to-3.x and 3.x-to-4.x migration guidance.",
    severity: "high",
    replacement: "Spring Boot 4.1.x",
    replacements: [
      {
        purl: "pkg:maven/org.springframework.boot/spring-boot",
        name: "Spring Boot 4.1.x",
        kind: "upgrade",
        vers: "vers:maven/>=4.1.0|<4.2.0-alpha",
        note: "Use a current GA 4.1 patch with Java 17 or later. Follow Spring's staged upgrade guidance.",
      },
    ],
    sources: [
      {
        title: "Spring Boot 2.7.18 and the end of open-source support for 2.x",
        url: "https://spring.io/blog/2023/11/23/spring-boot-2-7-18-available-now/",
        accessedAt: "2026-12-04",
      },
      {
        title: "Spring Boot 4.1 support dates",
        url: "https://api.spring.io/projects/spring-boot/generations/4.1.x",
        accessedAt: "2026-12-04",
      },
    ],
    provenance: {
      observedAt: "2026-10-25",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["codex-agent", "Aaqibhafeezkhan"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Spring Boot 2.7's extended commercial support does not mean the 2.x line remains in community open-source support.",
        "Spring Boot 3 requires Java 17 or later and includes the Jakarta EE namespace migration; complete the 2.x-to-3.x changes before moving to 4.x.",
      ],
      steps: [
        {
          id: "upgrade-to-spring-boot-3",
          title: "Upgrade through Spring Boot 3.x in stages",
          instructions:
            "Follow the official Spring Boot 3 migration guide, move to Java 17 or later, and migrate Java EE javax APIs to their Jakarta equivalents where required.",
          targets: "declaration",
        },
        {
          id: "upgrade-to-spring-boot-4",
          title: "Move to a supported 4.x release",
          instructions:
            "Follow the Spring Boot 4 migration guide, align Spring Framework and managed dependencies, and remove configuration deprecated by the intermediate releases.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and run the project's tests after the upgrade.",
        },
        {
          command: "./mvnw -B dependency:tree || ./gradlew dependencies",
          purpose: "Check that the resolved dependency graph uses a consistent supported Spring Boot line.",
        },
      ],
    },
  },
  {
    id: "java.maven.spring-boot.legacy-3x.end-of-support",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=3.0.0|<4.0.0",
    event: "end-of-support",
    title: "Spring Boot 3.x is out of open-source support",
    summary:
      "Spring Boot 3.x has reached the end of its open-source support lifecycle. The 3.3.x and 3.4.x lines were explicitly marked as the end of OSS support, and 3.5.16 was announced as the last OSS release of the 3.5.x generation. Commercial support may be available separately. Upgrade to a supported 4.x line.",
    severity: "high",
    replacement: "Spring Boot 4.1.x",
    replacements: [
      {
        purl: "pkg:maven/org.springframework.boot/spring-boot",
        name: "Spring Boot 4.1.x",
        kind: "upgrade",
        vers: "vers:maven/>=4.1.0|<4.2.0-alpha",
        note: "Use a current GA 4.1 patch with Java 17 or later. Follow Spring's staged upgrade guidance.",
      },
    ],
    sources: [
      {
        title: "Spring Boot 3.3.13 — end of open-source support",
        url: "https://spring.io/blog/2025/06/19/spring-boot-3-3-13-available-now/",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261025000000/https://spring.io/blog/2025/06/19/spring-boot-3-3-13-available-now/",
        archivedAt: "2026-10-25",
      },
      {
        title: "Spring Boot 3.4.13 — end of open-source support",
        url: "https://spring.io/blog/2025/12/18/spring-boot-3-4-13-available-now/",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261025000000/https://spring.io/blog/2025/12/18/spring-boot-3-4-13-available-now/",
        archivedAt: "2026-10-25",
      },
      {
        title: "Spring Boot 3.5.16 — last OSS release of the 3.5.x generation",
        url: "https://spring.io/blog/2026/06/25/spring-boot-3-5-16-available-now/",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261025000000/https://spring.io/blog/2026/06/25/spring-boot-3-5-16-available-now/",
        archivedAt: "2026-10-25",
      },
      {
        title: "Spring Boot 4.1 support dates",
        url: "https://api.spring.io/projects/spring-boot/generations/4.1.x",
        accessedAt: "2026-12-04",
      },
    ],
    provenance: {
      observedAt: "2026-10-25",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["codex-agent", "Aaqibhafeezkhan"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Spring Boot 4 requires Java 17 or later; verify the selected build tool and all third-party starters support the target line.",
        "Read the Spring Boot 4 migration guide for removed APIs and dependency changes rather than treating this as a version-only bump.",
      ],
      steps: [
        {
          id: "update-spring-boot-version",
          title: "Update Spring Boot to a supported 4.x line",
          instructions:
            "Update the parent/BOM, direct Spring Boot dependencies, and Spring Boot build plugin to the same supported 4.x release.",
          targets: "declaration",
        },
        {
          id: "migrate-spring-boot-configuration",
          title: "Apply the 4.x migration guide",
          instructions:
            "Resolve migration changes for Spring Framework, Jakarta APIs, auto-configuration, and third-party starters; remove obsolete settings and keep dependency management aligned.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the application against the selected Spring Boot 4.x release.",
        },
        {
          command: "./mvnw -B dependency:tree || ./gradlew dependencies",
          purpose: "Confirm Spring Boot and Spring Framework dependencies resolve to a compatible 4.x stack.",
        },
      ],
    },
  },
  {
    id: "java.jdk.scheduled-end-of-support-27",
    ecosystem: "java",
    purl: "pkg:generic/java",
    vers: "vers:semver/>=27.0.0|<28.0.0",
    event: "scheduled-end-of-life",
    title: "Eclipse Temurin / OpenJDK 27 reaches end of availability in March 2027",
    summary:
      "The Eclipse Temurin support page lists Java 27 End of Availability as March 2027 (month precision; no day-of-month is published). This rule uses Temurin availability dates only and does not mix vendor roadmaps.",
    severity: "low",
    replacement: "Java 25 (LTS) or later",
    deadline: "2027-03-31",
    sources: [{ title: "Eclipse Temurin support", url: "https://adoptium.net/support/", accessedAt: "2026-11-15" }],
    provenance: { observedAt: "2026-11-15", reviewedAt: "2026-11-15", reviewer: "unreviewed", method: "manual" },
    migration: {
      constraints: [
        "Keep the JDK in the build files, the version pin files, CI, and container images on one supported release; a long-term-support release avoids repeating this migration every six months.",
        "Check that the Gradle or Maven version in the project can run on the target JDK (the Gradle compatibility matrix lists the supported Java versions).",
        "A compile level (`maven.compiler.release`, `sourceCompatibility`) is not the JDK that runs the code: lower it only if the code must still run on an older runtime.",
      ],
      steps: [
        {
          id: "update-jdk-declaration",
          title: "Move the reported declaration to a supported JDK",
          instructions:
            "Change the reported version to a long-term-support release (see the replacement) in the build file or the version pin file.",
          targets: "declaration",
        },
        {
          id: "align-jdk-surfaces",
          title: "Align the other JDK declarations",
          instructions:
            "Update every other pom.xml, Gradle toolchain, `.java-version`, `.sdkmanrc`, `.tool-versions`, CI JDK setup, and container base image that names the old release, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "./mvnw -B verify || ./gradlew build",
          purpose: "Build and test the project on the new JDK with the wrapper the project uses.",
        },
        {
          command: "java -version",
          purpose: "Confirm the JDK on the path (or the one the toolchain selects) is the intended release.",
        },
      ],
    },
    "x-java": {
      vendor: "eclipse-temurin",
      featureRelease: 27,
      endOfAvailabilityMonth: "2027-03",
      endOfLifeMonth: "2027-03",
      kind: "runtime",
      scheduled: true,
    },
  },
  {
    id: "java.maven.spring-boot.end-of-support-3.1",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=3.1.0|<3.2.0",
    event: "end-of-support",
    title: "Spring Boot 3.1 open-source support ended on 2024-06-30",
    summary: "Spring Boot 3.1 reached the end of open-source support on 2024-06-30.",
    severity: "high",
    deadline: "2024-06-30",
    replacement: "Spring Boot 4.1.x",
    replacements: [
      {
        purl: "pkg:maven/org.springframework.boot/spring-boot",
        name: "Spring Boot 4.1.x",
        kind: "upgrade",
        vers: "vers:maven/>=4.1.0|<4.2.0-alpha",
        note: "Use a current GA 4.1 patch with Java 17 or later. Follow Spring's staged upgrade guidance.",
      },
    ],
    sources: [
      {
        title: "Spring Boot 3.1 support dates",
        url: "https://api.spring.io/projects/spring-boot/generations/3.1.x",
        accessedAt: "2026-12-04",
      },
      {
        title: "Spring Boot 4.1 support dates",
        url: "https://api.spring.io/projects/spring-boot/generations/4.1.x",
        accessedAt: "2026-12-04",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["codex-agent", "arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-1.5",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=1.5.0|<1.6.0",
    event: "end-of-extended-support",
    title: "Spring Boot 1.5 commercial support ends on 2020-11-30",
    summary: "Commercial enterprise support for Spring Boot 1.5 ends on 2020-11-30.",
    severity: "medium",
    deadline: "2020-11-30",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-2.0",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.0.0|<2.1.0",
    event: "end-of-extended-support",
    title: "Spring Boot 2.0 commercial support ends on 2020-06-30",
    summary: "Commercial enterprise support for Spring Boot 2.0 ends on 2020-06-30.",
    severity: "medium",
    deadline: "2020-06-30",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-2.1",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.1.0|<2.2.0",
    event: "end-of-extended-support",
    title: "Spring Boot 2.1 commercial support ends on 2021-01-31",
    summary: "Commercial enterprise support for Spring Boot 2.1 ends on 2021-01-31.",
    severity: "medium",
    deadline: "2021-01-31",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-2.2",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.2.0|<2.3.0",
    event: "end-of-extended-support",
    title: "Spring Boot 2.2 commercial support ends on 2022-01-31",
    summary: "Commercial enterprise support for Spring Boot 2.2 ends on 2022-01-31.",
    severity: "medium",
    deadline: "2022-01-31",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-2.3",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.3.0|<2.4.0",
    event: "end-of-extended-support",
    title: "Spring Boot 2.3 commercial support ends on 2022-08-31",
    summary: "Commercial enterprise support for Spring Boot 2.3 ends on 2022-08-31.",
    severity: "medium",
    deadline: "2022-08-31",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-2.4",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.4.0|<2.5.0",
    event: "end-of-extended-support",
    title: "Spring Boot 2.4 commercial support ends on 2023-02-28",
    summary: "Commercial enterprise support for Spring Boot 2.4 ends on 2023-02-28.",
    severity: "medium",
    deadline: "2023-02-28",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-2.5",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.5.0|<2.6.0",
    event: "end-of-extended-support",
    title: "Spring Boot 2.5 commercial support ends on 2023-08-31",
    summary: "Commercial enterprise support for Spring Boot 2.5 ends on 2023-08-31.",
    severity: "medium",
    deadline: "2023-08-31",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-2.6",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.6.0|<2.7.0",
    event: "end-of-extended-support",
    title: "Spring Boot 2.6 commercial support ends on 2024-02-29",
    summary: "Commercial enterprise support for Spring Boot 2.6 ends on 2024-02-29.",
    severity: "medium",
    deadline: "2024-02-29",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-2.7",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=2.7.0|<2.8.0",
    event: "end-of-extended-support",
    title: "Spring Boot 2.7 commercial support ends on 2029-06-30",
    summary: "Commercial enterprise support for Spring Boot 2.7 ends on 2029-06-30.",
    severity: "medium",
    deadline: "2029-06-30",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-3.0",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=3.0.0|<3.1.0",
    event: "end-of-extended-support",
    title: "Spring Boot 3.0 commercial support ends on 2024-12-31",
    summary: "Commercial enterprise support for Spring Boot 3.0 ends on 2024-12-31.",
    severity: "medium",
    deadline: "2024-12-31",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-3.1",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=3.1.0|<3.2.0",
    event: "end-of-extended-support",
    title: "Spring Boot 3.1 commercial support ends on 2025-06-30",
    summary: "Commercial enterprise support for Spring Boot 3.1 ends on 2025-06-30.",
    severity: "medium",
    deadline: "2025-06-30",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-3.2",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=3.2.0|<3.3.0",
    event: "end-of-extended-support",
    title: "Spring Boot 3.2 commercial support ends on 2025-12-31",
    summary: "Commercial enterprise support for Spring Boot 3.2 ends on 2025-12-31.",
    severity: "medium",
    deadline: "2025-12-31",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-3.3",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=3.3.0|<3.4.0",
    event: "end-of-extended-support",
    title: "Spring Boot 3.3 commercial support ends on 2026-06-30",
    summary: "Commercial enterprise support for Spring Boot 3.3 ends on 2026-06-30.",
    severity: "medium",
    deadline: "2026-06-30",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-3.4",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=3.4.0|<3.5.0",
    event: "end-of-extended-support",
    title: "Spring Boot 3.4 commercial support ends on 2026-12-31",
    summary: "Commercial enterprise support for Spring Boot 3.4 ends on 2026-12-31.",
    severity: "medium",
    deadline: "2026-12-31",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.spring-boot.extended-support-3.5",
    ecosystem: "java",
    purl: "pkg:maven/org.springframework.boot/spring-boot",
    vers: "vers:maven/>=3.5.0|<3.6.0",
    event: "end-of-extended-support",
    title: "Spring Boot 3.5 commercial support ends on 2032-06-30",
    summary: "Commercial enterprise support for Spring Boot 3.5 ends on 2032-06-30.",
    severity: "medium",
    deadline: "2032-06-30",
    replacement: "Spring Boot 4.1.x",
    sources: [
      {
        title: "Spring Boot support policy",
        url: "https://spring.io/projects/spring-boot#support",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: {
      observedAt: "2026-11-27",
      reviewedAt: "2026-11-27",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
  },
  {
    id: "java.maven.log4j.end-of-life-1x",
    ecosystem: "java",
    purl: "pkg:maven/log4j/log4j",
    vers: "vers:maven/>=1.0.0|<2.0.0",
    event: "end-of-life",
    title: "Apache Log4j 1.x reached end of life",
    summary:
      "The Apache Logging Services Project Management Committee announced on 2015-08-05 that Log4j 1.x had reached end of life. Maven Central lists the releases under log4j:log4j.",
    severity: "high",
    deadline: "2015-08-05",
    sources: [
      {
        title: "Download Apache Log4j 1.2 and end-of-life notice",
        url: "https://logging.apache.org/log4j/1.x/download.html",
        accessedAt: "2026-12-02",
      },
      {
        title: "log4j:log4j version metadata on Maven Central",
        url: "https://repo.maven.apache.org/maven2/log4j/log4j/maven-metadata.xml",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "java.api.nashorn.removed",
    ecosystem: "java",
    purl: "pkg:generic/java",
    vers: "vers:semver/>=15.0.0",
    event: "removed",
    title: "Bundled Nashorn scripting is removed",
    summary: "JDK 15 removed its bundled Nashorn JavaScript engine, including the jdk.nashorn.api.scripting package.",
    severity: "high",
    replacement: "Use standalone OpenJDK Nashorn and migrate imports from jdk.nashorn to org.openjdk.nashorn.",
    replacements: [
      {
        purl: "pkg:maven/org.openjdk.nashorn/nashorn-core",
        name: "OpenJDK Nashorn",
        kind: "successor",
        vers: "vers:maven/15.7",
        note: "Java 11+. Update Nashorn imports and the JPMS module to org.openjdk.nashorn. Version 15.7 removes Security Manager support.",
      },
    ],
    sources: [
      {
        title: "JEP 372: Remove the Nashorn JavaScript Engine",
        url: "https://openjdk.org/jeps/372",
        accessedAt: "2026-12-04",
      },
      {
        title: "OpenJDK Nashorn project README",
        url: "https://github.com/openjdk/nashorn#readme",
        accessedAt: "2026-12-04",
      },
      {
        title: "OpenJDK Nashorn changelog",
        url: "https://github.com/openjdk/nashorn/blob/main/CHANGELOG.md",
        accessedAt: "2026-12-04",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-04", reviewer: "codex-agent", method: "manual" },
    usage: [
      { kind: "import", language: "java", module: "jdk.nashorn.api.scripting.NashornScriptEngineFactory" },
      { kind: "import", language: "kotlin", module: "jdk.nashorn.api.scripting.NashornScriptEngineFactory" },
    ],
    "x-usage": { scope: "source" },
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "java",
  freshness: { maxReviewAgeDays: 180 },
  rules: [...rules],
};

export default rules;
