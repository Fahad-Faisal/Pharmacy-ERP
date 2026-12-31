# CareGrid Pharmacy ERP — Spring Boot Migration Strategy

This backend is deliberately structured so a future engineering team can migrate modules incrementally or completely to **Java 21+ / Spring Boot 3.x** without breaking Next.js frontend contracts or database invariants.

## 1. Architectural Mapping

| TypeScript / NestJS Construct | Java / Spring Boot Equivalent |
| --- | --- |
| `src/modules/<domain>/domain/` | Pure POJOs, Domain Services, Value Objects (`BigDecimal`, Enums) |
| `src/modules/<domain>/application/` | `@Service` Use Case classes with `@Transactional` |
| `src/modules/<domain>/dto/` | Java `record` DTOs with Jakarta Bean Validation (`@NotNull`, `@DecimalMin`) |
| `src/modules/<domain>/repositories/` | Spring Data JPA / jOOQ / JDBC Template Repository interfaces & impls |
| `src/modules/<domain>/controllers/` | `@RestController` mapped to `/api/v1/...` with `@PreAuthorize` |
| `common/money/Money` | `java.math.BigDecimal` with `RoundingMode.HALF_UP` + `CurrencyUnit` |
| `infrastructure/database/TransactionManager` | Spring `PlatformTransactionManager` / `@Transactional` |
| `jose` JWKS JWT verification | `spring-boot-starter-oauth2-resource-server` (`jwk-set-uri`) |
| `domain_outbox_events` | Spring `@Scheduled` / Transactional Outbox Poller |
| `openapi.json` | Springdoc OpenAPI / contract-first verification |

## 2. Migration Guardrails Preserved in Codebase

1. **Zero NestJS Imports in `domain/`**: Domain entities, state machines, and calculation engines (FEFO, commission, double-entry balance validation, payroll rules) are framework-agnostic.
2. **Explicit SQL Schema Ownership**: PostgreSQL migrations (`migrations/*.sql`) are pure SQL, independent of Prisma runtime specifics. Spring Boot Flyway/Liquibase can adopt the exact schema directly.
3. **Standards-Based Auth**: Supabase Auth JWTs are verified as standard OIDC/JWTs via JWKS (`sub`, `iss`, `aud`), directly portable to Spring Security OAuth2 Resource Server.
4. **Vendor-Neutral Abstractions**: Storage (`IStorageProvider`), Cache (`ICacheProvider`), Email (`IEmailProvider`), SMS (`ISmsProvider`), and Maps (`IMapsProvider`) isolate all external SaaS choices.
5. **Contract-First API**: Versioned `/api/v1/*` paths, deterministic JSON envelopes, and exported `openapi.generated.json` ensure the Next.js frontend remains completely decoupled.
