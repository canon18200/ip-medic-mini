FROM python:3.12-slim
WORKDIR /app
# 项目根：server.py + 静态前端
COPY . /app
ENV PYTHONUNBUFFERED=1
ENV PORT=8000
ENV IPM_DATA_DIR=/data
RUN mkdir -p /data
EXPOSE 8000
CMD ["python", "server.py", "--port", "8000", "--data-dir", "/data", "--bind", "0.0.0.0"]
