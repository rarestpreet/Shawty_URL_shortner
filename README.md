# URL Shortener (Spring Boot)

A high-performance URL shortener service built with **Spring Boot**, **Spring Web**, **Spring Data Redis**, and **Lombok**, featuring environment variable configuration via `.env`.

---

## 🚀 Tech Stack

- **Java**: 21+
- **Framework**: Spring Boot
- **Web**: Spring Web (Spring MVC / REST)
- **Cache & Persistence**: Spring Data Redis (Lettuce client)
- **Boilerplate Reduction**: Project Lombok
- **Environment Management**: `io.github.cdimascio:dotenv-java`
- **Build Tool**: Apache Maven (`mvn` / `./mvnw`)

---

## 📁 Project Structure

```text
UrlShortner/
├── .env                     # Local environment variables (git-ignored)
├── .env.example             # Template for environment variables
├── .gitignore               # Standard ignores (build, IDE, .env, OS files)
├── pom.xml                  # Maven project configuration & dependencies
├── README.md                # Project documentation
├── src/
│   ├── main/
│   │   ├── java/com/urlshortner/
│   │   │   ├── UrlshortnerApplication.java  # Main application entry point & .env loader
│   │   │   ├── config/
│   │   │   │   └── RedisConfig.java         # RedisTemplate bean & serialization setup
│   │   │   ├── controller/
│   │   │   │   └── HealthController.java    # Sample health endpoint
│   │   │   └── dto/
│   │   │       └── UrlShortnerHealthResponse.java # Lombok-powered DTO
│   │   └── resources/
│   │       └── application.properties       # Application configuration mapped to env vars
│   └── test/
│       └── java/com/urlshortner/
│           ├── UrlshortnerApplicationTests.java # Context load test
│           └── controller/
│               └── HealthControllerTest.java    # WebMvc MockMvc endpoint test
```

---

## ⚙️ Configuration & Environment Variables

The application automatically loads variables from `.env` in the project root if present, falling back to default values or system environment variables.

### Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `SERVER_PORT` | HTTP port for the Spring Boot application | `8080` |
| `REDIS_HOST` | Redis server hostname | `localhost` |
| `REDIS_PORT` | Redis server port | `6379` |
| `REDIS_PASSWORD` | Redis authentication password (optional) | _(empty)_ |
| `REDIS_TIMEOUT` | Redis connection timeout in milliseconds | `60000` |

### Setup `.env`

Copy the sample file to `.env`:

```bash
cp .env.example .env
```

---

## 🛠️ Prerequisites

- **Java JDK 21+** installed (`java -version`)
- **Maven 3.8+** (or use the included `./mvnw` wrapper)
- **Redis server** running locally or in Docker

To run Redis quickly with Docker:

```bash
docker run -d --name redis-urlshortner -p 6379:6379 redis:alpine
```

---

## 🏃 Running the Application

### Using Maven:

```bash
# Using local Maven
mvn spring-boot:run

# Or using the Maven wrapper
./mvnw spring-boot:run
```

The application will start on `http://localhost:8080` (or the port defined in `.env`).

---

## 🧪 Testing

Run all unit and integration tests:

```bash
mvn clean test
```

### Health Check Endpoint

Verify the service is running:

```bash
curl http://localhost:8080/api/health
```

Expected response:

```json
{
  "status": "UP",
  "service": "urlshortner",
  "timestamp": "2026-09-29T13:30:00Z"
}
```

---

## 📦 Building for Production

Build the executable JAR package:

```bash
mvn clean package -DskipTests
```

The compiled JAR will be located in the `target/` directory:

```bash
java -jar target/urlshortner-0.0.1-SNAPSHOT.jar
```
