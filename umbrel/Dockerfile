FROM python:3.13-alpine
RUN apk add --no-cache git openssh-keygen tzdata
# ssh-keygen prüft Unterschriften nur, wenn der Benutzer im System bekannt ist
ARG ID=1000
RUN getent passwd "$ID" >/dev/null || adduser -D -H -u "$ID" homeplan
COPY updater.py /app/updater.py
CMD ["python", "-I", "/app/updater.py"]
