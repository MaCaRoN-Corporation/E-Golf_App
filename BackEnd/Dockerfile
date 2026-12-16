FROM python:3.15-slim

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py ./

EXPOSE 4000

CMD ["flask", "run", "--host=0.0.0.0", "--port=4000"]
