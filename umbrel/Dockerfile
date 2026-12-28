FROM python:3.13-alpine
RUN apk add --no-cache git openssh-keygen tzdata
COPY updater.py /app/updater.py
CMD ["python", "-I", "/app/updater.py"]
