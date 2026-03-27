FROM mcr.microsoft.com/playwright:v1.49.0-jammy

WORKDIR /app

# Install dependencies first
COPY package*.json ./
RUN npm ci

# Copy bot source code
COPY . .

# Environment variables for Docker/Railway
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV HEADLESS=true
ENV CHROME_BIN=/usr/bin/google-chrome

# If setting this up on a cloud schedule (like Railway), run the scheduler
# which wakes up every Saturday at 6:55 PM
CMD ["npm", "run", "schedule"]
